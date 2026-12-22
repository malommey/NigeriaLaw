// server.js — NaijaLaw Encrypted Interactive Legal Chat (Groq gpt-oss-120b)
import express from "express";
import cors from "cors";
import crypto from "crypto";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const GROQ_API_KEY = process.env.GROQ_API_KEY;

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "naijalaw-backend",
    hasGroqKey: !!GROQ_API_KEY,
    mode: "encrypted-chat-groq-gpt-oss-120b"
  });
});

// ── Key derivation (must match browser PBKDF2 exactly) ─────────
function deriveKey(passphrase) {
  return crypto.pbkdf2Sync(passphrase, "naijalaw-salt-v1", 100000, 32, "sha256");
}

// Format: ivHex:combinedHex (combined = ciphertext || 16-byte GCM tag)
function decryptPayload(payloadStr, passphrase) {
  const [ivHex, combinedHex] = payloadStr.split(":");
  if (!ivHex || !combinedHex) throw new Error("Invalid encrypted payload");

  const key = deriveKey(passphrase);
  const iv = Buffer.from(ivHex, "hex");
  const combined = Buffer.from(combinedHex, "hex");

  const tag = combined.subarray(combined.length - 16);
  const ciphertext = combined.subarray(0, combined.length - 16);

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  let out = decipher.update(ciphertext);
  out = Buffer.concat([out, decipher.final()]);
  return JSON.parse(out.toString("utf8"));
}

function encryptPayload(obj, passphrase) {
  const key = deriveKey(passphrase);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([
    cipher.update(JSON.stringify(obj), "utf8"),
    cipher.final()
  ]);
  const tag = cipher.getAuthTag();
  const combined = Buffer.concat([enc, tag]);
  return `${iv.toString("hex")}:${combined.toString("hex")}`;
}

// ── Fast Groq call (same model as your school tutor) ───────────
async function callGroq(prompt) {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${GROQ_API_KEY}`
    },
    body: JSON.stringify({
      model: "openai/gpt-oss-120b",
      messages: [
        {
          role: "system",
          content: "You are a senior Nigerian barrister. Respond ONLY with valid JSON, no markdown, no backticks."
        },
        { role: "user", content: prompt }
      ],
      temperature: 0.25,
      response_format: { type: "json_object" }
    })
  });

  const data = await response.json();
  if (data.error) throw new Error(data.error.message);
  return data.choices[0].message.content;
}

app.post("/api/chat", async (req, res) => {
  try {
    const { encryptedPayload, passphrase } = req.body || {};
    if (!encryptedPayload || !passphrase) {
      return res.status(400).json({ error: "encryptedPayload and passphrase required" });
    }
    if (!GROQ_API_KEY) {
      return res.status(500).json({ error: "GROQ_API_KEY missing on Render" });
    }

    const state = decryptPayload(encryptedPayload, passphrase);
    const { complaint, stateName, evidence = [], history = [], userMessage } = state;

    const evidenceText = evidence.length > 0
      ? evidence.map((e, i) => `${i + 1}. [${e.type}] ${e.desc}`).join("\n")
      : "None provided";

    const historyText = history.length > 0
      ? history.map(m => `${m.role === "user" ? "Barrister" : "AI"}: ${m.content}`).join("\n")
      : "No prior conversation.";

    const prompt = `
You are a senior Nigerian barrister conducting an interactive pre-trial stress-test with a colleague.
Analyze strictly under NIGERIAN STATUTE LAW (Constitution 1999, Evidence Act 2011, ACJA 2015, Criminal Code / Penal Code, Labour Act, VAPP Act, etc.).
NEVER cite case law. Cite exact statute sections only.

Case Context:
- Jurisdiction/State: ${stateName}
- Complaint: ${complaint}
- Evidence:
${evidenceText}

Prior Conversation:
${historyText}

New Message from Barrister:
${userMessage || "Initial case check"}

Return ONLY valid JSON:
{
  "reply": "<direct conversational response to the barrister, updating the case strategy>",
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
      "ground": "<e.g. Hearsay / Unadopted statement>",
      "section": "<exact statutory ground>",
      "detail": "<why the other side will object to THIS evidence>"
    }
  ],
  "missing_evidence": ["<specific evidence still needed>"],
  "counter_argument": "<how the opponent will defend and under what statute>",
  "issues_to_preserve": ["<what to note on the record for appeal>"]
}
`;

    let text = await callGroq(prompt);
    text = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

    let analysis;
    try {
      analysis = JSON.parse(text);
    } catch {
      return res.status(500).json({ error: "AI returned invalid JSON: " + text.substring(0, 200) });
    }

    const encryptedResponse = encryptPayload(analysis, passphrase);
    res.json({ encryptedResponse });
  } catch (err) {
    console.error("Chat error:", err);
    res.status(500).json({ error: "Chat error: " + (err.message || "unknown") });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Backend running on port ${PORT} — Groq gpt-oss-120b`);
});
