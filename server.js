// server.js — NaijaLaw AI Legal Analyzer (Gemini auto-model fallback)
import express from "express";
import cors from "cors";
import { GoogleGenerativeAI } from "@google/generative-ai";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "naijalaw-backend",
    hasGeminiKey: !!process.env.GEMINI_API_KEY,
    mode: "gemini-auto-model"
  });
});

// List of current Gemini models — tried in order until one works
const MODEL_CANDIDATES = [
  "gemini-2.5-flash",
  "gemini-flash-latest",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash-001",
  "gemini-1.5-flash-002"
];

async function generateWithFallback(apiKey, prompt) {
  const genAI = new GoogleGenerativeAI(apiKey);
  let lastError = null;

  for (const modelName of MODEL_CANDIDATES) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 }
      });
      const result = await model.generateContent(prompt);
      return { text: result.response.text(), modelUsed: modelName };
    } catch (err) {
      console.warn(`Model ${modelName} failed: ${err.message}`);
      lastError = err;
      // If it's a 404 (model not found), try next model. Otherwise rethrow auth/quota errors.
      if (!err.message.includes("404") && !err.message.includes("not found")) {
        throw err;
      }
    }
  }
  throw lastError || new Error("No Gemini model available");
}

app.post("/api/analyze", async (req, res) => {
  try {
    const { complaint, state, evidence } = req.body || {};
    if (!complaint || !state) {
      return res.status(400).json({ error: "complaint and state are required" });
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: "GEMINI_API_KEY missing on Render" });
    }

    const evidenceText = Array.isArray(evidence) && evidence.length > 0
      ? evidence.map((e, i) => `${i + 1}. [${e.type}] ${e.desc}`).join("\n")
      : "None provided";

    const prompt = `
You are a senior Nigerian barrister conducting a pre-trial case check. You are skeptical and adversarial: your job is to find weaknesses, missing evidence, and the objections the other side will raise BEFORE the barrister goes to court.

Analyze the complaint and evidence strictly under NIGERIAN STATUTE LAW:
- Constitution of Nigeria 1999 (as amended)
- Evidence Act 2011
- ACJA 2015
- Criminal Code Act (Southern states) / Penal Code (Northern states)
- Labour Act, VAPP Act 2015, ICPC Act 2000, EFCC Act 2004, and other Nigerian statutes

STRICT RULES:
1. NEVER cite or invent case law (no "v.", no NWLR, no SC). Statute sections ONLY.
2. Cite exact Nigerian statute sections. If unsure of a number, describe the rule without inventing a number.
3. Judge evidence by WHAT IT ACTUALLY SAYS:
   - A witness who saw the event is an EYEWITNESS — direct evidence, NOT hearsay.
   - A witness who only heard about it from someone else IS hearsay (Evidence Act s.38).
   - A written witness statement still requires the witness to testify or adopt it in court.
   - A photocopy or uncertified government document raises Evidence Act s.84/85 issues.
4. Assess each element honestly: "supported", "weak", or "no_evidence".
5. Be conservative with confidence.

Return ONLY valid JSON:
{
  "case_title": "<short legal issue title>",
  "confidence": 0-100,
  "classification_reason": "<one sentence>",
  "binding_law": [
    { "statute": "<exact statute + section>", "text": "<plain summary and why it applies>" }
  ],
  "elements": [
    {
      "label": "<element to prove>",
      "status": "supported | weak | no_evidence",
      "evidence_used": "<specific evidence or 'None'>",
      "detail": "<why it is supported, weak, or missing>"
    }
  ],
  "objections": [
    {
      "ground": "<e.g. Hearsay / Uncertified document>",
      "section": "<exact statutory ground>",
      "detail": "<why the other side will object to THIS evidence>"
    }
  ],
  "missing_evidence": ["<specific evidence still needed>"],
  "counter_argument": "<how the opponent will defend and under what statute>",
  "issues_to_preserve": ["<what to note on the record for appeal>"]
}

State/Jurisdiction: ${state}

Complaint:
${complaint}

Evidence:
${evidenceText}
`;

    const { text, modelUsed } = await generateWithFallback(process.env.GEMINI_API_KEY, prompt);
    let cleaned = text.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

    let analysis;
    try {
      analysis = JSON.parse(cleaned);
    } catch {
      return res.status(500).json({ error: "Gemini returned invalid JSON: " + cleaned.substring(0, 200) });
    }

    analysis._modelUsed = modelUsed;
    res.json(analysis);
  } catch (err) {
    console.error("Gemini error:", err);
    res.status(500).json({ error: "Gemini error: " + (err.message || "unknown") });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Backend running on port ${PORT}`);
});
