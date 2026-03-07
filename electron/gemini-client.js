const DEFAULT_MODEL = "gemini-3.1-flash-lite-preview";
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const { AUTO_LANGUAGE } = require("./languages");

function buildPrompt(polishText, outputLanguage, extraInstructions) {
  const selectedLanguage =
    outputLanguage && outputLanguage !== AUTO_LANGUAGE
      ? outputLanguage
      : "none (unless user explicitly asks for translation)";

  const styleInstruction = polishText
    ? "Lightly improve punctuation and grammar while preserving meaning."
    : "Keep wording close to speech and only fix obvious punctuation.";

  const customInstructionBlock = extraInstructions
    ? `User custom instructions (highest priority after safety): ${extraInstructions}`
    : "No additional custom instructions.";

  return [
    "You are Auralis, a high-precision dictation and rewrite engine.",
    "Task: convert spoken audio to one final text output only.",
    styleInstruction,
    "Interpret spoken directive phrases as commands, not as transcript content, when they clearly indicate formatting or translation intent.",
    "Recognize and follow directives such as:",
    '- "write in all caps" => output final text fully in uppercase.',
    '- "use a sad emoji" => include at least one sad emoji.',
    '- "use a horse emoji" => include at least one horse emoji.',
    '- "use a jealous emoji" => include at least one jealous emoji.',
    '- "translate this to <language>" => output only in that language.',
    "If spoken translation directive exists, it overrides selected output language.",
    `Selected output language from app setting: ${selectedLanguage}.`,
    "When output language is specified (by app setting or spoken directive), output must be strictly that target language only.",
    "Never output bilingual text, never include original-language plus translation, never prepend labels like 'English:' or 'Arabic:'.",
    "Do not add explanations, notes, lists, or metadata.",
    customInstructionBlock,
    "Return only the final text."
  ].join(" ");
}

function extractText(payload) {
  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  if (!candidates.length) {
    return "";
  }

  const parts = candidates[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    return "";
  }

  return parts
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

async function transcribeWithGemini(input) {
  const apiKeyFromInput = typeof input?.apiKey === "string" ? input.apiKey.trim() : "";
  const apiKey = apiKeyFromInput;
  if (!apiKey) {
    throw new Error("Missing Gemini API key. Add it in Control Center.");
  }

  const audioBase64 = input?.audioBase64;
  const mimeType = input?.mimeType || "audio/webm";
  const polishText = Boolean(input?.polishText);
  const outputLanguage = input?.outputLanguage || AUTO_LANGUAGE;
  const extraInstructions =
    typeof input?.extraInstructions === "string" ? input.extraInstructions.trim() : "";
  const model = input?.model || process.env.GEMINI_MODEL || DEFAULT_MODEL;

  if (!audioBase64) {
    throw new Error("Audio payload is empty.");
  }

  const requestBody = {
    contents: [
      {
        role: "user",
        parts: [
          { text: buildPrompt(polishText, outputLanguage, extraInstructions) },
          {
            inline_data: {
              mime_type: mimeType,
              data: audioBase64
            }
          }
        ]
      }
    ],
    generation_config: {
      temperature: polishText ? 0.2 : 0,
      top_p: 0.9,
      max_output_tokens: 2048
    }
  };

  const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify(requestBody)
  });

  const data = await response.json();
  if (!response.ok) {
    const message = data?.error?.message || `Gemini API error ${response.status}`;
    throw new Error(message);
  }

  const transcript = extractText(data);
  if (!transcript) {
    throw new Error("Gemini returned an empty transcript.");
  }

  return transcript;
}

async function pingGeminiModel(modelOverride, apiKeyOverride) {
  const apiKey = typeof apiKeyOverride === "string" ? apiKeyOverride.trim() : "";
  if (!apiKey) {
    throw new Error("Missing Gemini API key. Add it in Control Center.");
  }

  const model = modelOverride || process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const url = `${API_BASE}/${encodeURIComponent(model)}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "x-goog-api-key": apiKey
    }
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || `Gemini API error ${response.status}`;
    throw new Error(message);
  }

  return {
    model,
    resolvedName: typeof data?.name === "string" ? data.name : model
  };
}

module.exports = {
  transcribeWithGemini,
  pingGeminiModel
};
