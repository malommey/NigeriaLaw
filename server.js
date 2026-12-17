
// server.js — Node.js backend with AI classification
import express from "express";
import cors from "cors";
import OpenAI from "openai";

const app = express();
app.use(cors());
app.use(express.json());

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ── Your verified offence list (same as frontend) ──────────────
const OFFENCE_IDS = [
  "property_seizure",
  "rape",
  "armed_robbery",
  "fraud",
  "assault",
  "unlawful_detention",
  "unlawful_eviction",
  "unpaid_salary",
  "discrimination",
  "domestic_violence"
];

app.post("/api/analyze", async (req, res) => {
  try {
    const { complaint, state } = req.body;
    if (!complaint || !state) {
      return res.status(400).json({ error: "complaint and state are required" });
    }

    // ── 1. Ask the AI to classify the complaint ───────────────
    const systemPrompt = `
You are a Nigerian legal classifier. Read the complaint and decide which offence from the list below best fits.

Available offences: ${OFFENCE_IDS.join(", ")}

Rules:
- Return ONLY valid JSON.
- If the complaint matches one offence, return:
  { "offence_id": "<id>", "confidence": 0-100, "reason": "<short reason>" }
- If the complaint does NOT match any offence, return:
  { "offence_id": "UNCLASSIFIED", "confidence": 0, "reason": "<short reason>" }
- Do NOT invent offence IDs.
- Do NOT invent statutes or sections.
- Do NOT cite case law.
- Be conservative: if unsure, return UNCLASSIFIED.
`;

    const aiResponse = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Complaint: ${complaint}\nState: ${state}` }
      ],
      temperature: 0.1,
      response_format: { type: "json_object" }
    });

    let classification;
    try {
      classification = JSON.parse(aiResponse.choices[0].message.content);
    } catch {
      classification = { offence_id: "UNCLASSIFIED", confidence: 0, reason: "AI returned invalid JSON" };
    }

    // ── 2. Validate AI output against your verified list ─────
    if (classification.offence_id !== "UNCLASSIFIED" &&
        !OFFENCE_IDS.includes(classification.offence_id)) {
      classification = {
        offence_id: "UNCLASSIFIED",
        confidence: 0,
        reason: "AI returned unknown offence id — rejected"
      };
    }

    res.json(classification);
  } catch (err) {
    console.error("AI error:", err);
    res.status(500).json({
      offence_id: "UNCLASSIFIED",
      confidence: 0,
      reason: "AI service unavailable"
    });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Backend running on port ${PORT}`);
});
