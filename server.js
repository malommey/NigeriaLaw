// server.js — NaijaLaw AI Legal Analyzer (Google Gemini free tier)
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
    mode: "gemini-free"
  });
});

app.post("/api/analyze", async (req, res) => {
  try {
    const { complaint, state, evidence } = req.body || {};
    if (!complaint || !state) {
      return res.status(400).json({ error: "complaint and state are required" });
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: "GEMINI_API_KEY missing on Render" });
    }

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({
      model: "gemini-1.5-flash",
      generationConfig: { responseMimeType: "application/json", temperature: 0.2 }
    });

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

    const result = await model.generateContent(prompt);
    let text = result.response.text().trim();
    text = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

    let analysis;
    try {
      analysis = JSON.parse(text);
    } catch {
      return res.status(500).json({ error: "Gemini returned invalid JSON" });
    }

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
