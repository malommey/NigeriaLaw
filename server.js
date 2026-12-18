// server.js — NaijaLaw AI Legal Analyzer (no hardcoded rules)
import express from "express";
import cors from "cors";
import OpenAI from "openai";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "naijalaw-backend",
    hasOpenAIKey: !!process.env.OPENAI_API_KEY,
    mode: "full-ai-analysis"
  });
});

app.post("/api/analyze", async (req, res) => {
  try {
    const { complaint, state, evidence } = req.body || {};
    if (!complaint || !state) {
      return res.status(400).json({ error: "complaint and state are required" });
    }
    if (!process.env.OPENAI_API_KEY) {
      return res.status(500).json({ error: "OPENAI_API_KEY missing on Render" });
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    const evidenceText = Array.isArray(evidence) && evidence.length > 0
      ? evidence.map((e, i) => `${i + 1}. [${e.type}] ${e.desc}`).join("\n")
      : "None provided";

    const systemPrompt = `
You are a senior Nigerian barrister conducting a pre-trial case check. You are skeptical and adversarial: your job is to find weaknesses, missing evidence, and the objections the other side will raise BEFORE the barrister goes to court.

You must analyze the complaint and the evidence strictly under NIGERIAN STATUTE LAW:
- Constitution of the Federal Republic of Nigeria 1999 (as amended)
- Evidence Act 2011
- Administration of Criminal Justice Act (ACJA) 2015
- Criminal Code Act (Southern states) / Penal Code (Northern states)
- Labour Act, VAPP Act 2015, ICPC Act 2000, EFCC Act 2004, and other Nigerian statutes
- State-specific tenancy or environmental laws where relevant

STRICT RULES:
1. NEVER cite or invent case law (no "v.", no NWLR, no SC). Statute sections ONLY.
2. Cite exact Nigerian statute sections (e.g., "Constitution of Nigeria 1999, Section 44", "Evidence Act 2011, Section 38").
3. Do NOT invent statute sections. If unsure of a section number, describe the rule without a fake number.
4. Judge the evidence by WHAT IT ACTUALLY SAYS:
   - A witness who saw the event is an EYEWITNESS — that is direct evidence, NOT hearsay.
   - A witness who only heard about it from someone else IS hearsay (Evidence Act, s.38).
   - Note that a written witness statement alone still requires the witness to testify or adopt it in court.
   - A photocopy or uncertified government document raises Evidence Act s.84/85 issues.
5. Assess honestly whether each legal element has evidence: "supported", "weak", or "no_evidence".
6. Be conservative with confidence. If complaint is unclear or fits no offence, use "general_constitutional".

Return ONLY valid JSON in this exact structure:
{
  "case_title": "<short title of the legal issue, e.g. 'Unlawful Seizure of Property by Government Agency'>",
  "confidence": 0-100,
  "classification_reason": "<one sentence explaining the legal nature of the complaint>",
  "binding_law": [
    { "statute": "<exact statute + section>", "text": "<plain summary of what that section says and why it applies>" }
  ],
  "elements": [
    {
      "label": "<element the barrister must prove>",
      "status": "supported | weak | no_evidence",
      "evidence_used": "<which specific evidence proves it, or 'None'>",
      "detail": "<why it is supported, weak, or missing>"
    }
  ],
  "objections": [
    {
      "ground": "<e.g. Hearsay / Uncertified public document / Lack of foundation>",
      "section": "<exact Evidence Act or other statutory ground>",
      "detail": "<why the opposing side will object to THIS specific evidence>"
    }
  ],
  "missing_evidence": [
    "<specific evidence the barrister still needs to gather>"
  ],
  "counter_argument": "<how the government or opposing party will defend, and under what statute>",
  "issues_to_preserve": [
    "<what objections/grounds the barrister must note on the record for appeal>"
  ]
}
`;

    const aiResponse = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `State/Jurisdiction: ${state}\n\nComplaint:\n${complaint}\n\nEvidence:\n${evidenceText}`
        }
      ],
      temperature: 0.2,
      response_format: { type: "json_object" }
    });

    let analysis;
    try {
      analysis = JSON.parse(aiResponse.choices[0].message.content);
    } catch {
      return res.status(500).json({ error: "AI returned invalid JSON" });
    }

    res.json(analysis);
  } catch (err) {
    console.error("AI error:", err);
    res.status(500).json({ error: "AI error: " + (err.message || "unknown") });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Backend running on port ${PORT}`);
});
