import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** A minute of 16 kHz mono WAV is under 2 MB; anything this big is a mistake. */
const MAX_BYTES = 15 * 1024 * 1024;

type Language = { label: string; code: string; gemini: string; whisper: string | null };

/**
 * The five languages the recorder offers. `whisper` is null where the model
 * cannot hear the language at all, so we never pretend it did.
 */
const LANGUAGES: Record<string, Language> = {
  "en-ZA": { label: "English", code: "en-ZA", gemini: "English", whisper: "en" },
  "zu-ZA": { label: "isiZulu", code: "zu-ZA", gemini: "isiZulu", whisper: null },
  "nso-ZA": { label: "Sepedi", code: "nso-ZA", gemini: "Sepedi (Northern Sotho)", whisper: null },
  "ve-ZA": { label: "Tshivenda", code: "ve-ZA", gemini: "Tshivenda", whisper: null },
  "af-ZA": { label: "Afrikaans", code: "af-ZA", gemini: "Afrikaans", whisper: "af" },
};

const ALIASES: Record<string, string> = {
  en: "en-ZA", eng: "en-ZA", english: "en-ZA",
  zu: "zu-ZA", zul: "zu-ZA", zulu: "zu-ZA", isizulu: "zu-ZA",
  nso: "nso-ZA", sepedi: "nso-ZA", "northern-sotho": "nso-ZA",
  ve: "ve-ZA", ven: "ve-ZA", venda: "ve-ZA", tshivenda: "ve-ZA",
  af: "af-ZA", afr: "af-ZA", afrikaans: "af-ZA",
};

function findLanguage(raw: string): Language {
  const cleaned = raw.trim();
  const key = ALIASES[cleaned.toLowerCase()] ?? cleaned;
  return LANGUAGES[key] ?? LANGUAGES["en-ZA"];
}

type Provider = "gemini" | "openai" | "none";

function config() {
  const requested = (process.env.STT_PROVIDER || "").trim().toLowerCase();
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
  const openaiKey = process.env.STT_API_KEY || process.env.OPENAI_API_KEY || "";
  const provider: Provider =
    requested === "gemini" || (!requested && geminiKey)
      ? "gemini"
      : requested === "openai" || (!requested && openaiKey)
        ? "openai"
        : geminiKey
          ? "gemini"
          : openaiKey
            ? "openai"
            : "none";

  if (provider === "gemini") {
    return {
      provider,
      key: geminiKey,
      model: process.env.STT_MODEL || "gemini-3.1-flash-lite",
      base: (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, ""),
    };
  }
  if (provider === "openai") {
    return {
      provider,
      key: openaiKey,
      model: process.env.STT_MODEL || "whisper-1",
      base: (process.env.STT_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    };
  }
  return { provider, key: "", model: null as string | null, base: "" };
}

/** Lets the recorder pick the right engine before the owner taps the mic. */
export async function GET() {
  const { provider, key, model } = config();
  return NextResponse.json({
    configured: Boolean(key),
    provider: provider === "none" ? null : provider,
    model: key ? model : null,
    languages: Object.values(LANGUAGES).map((l) => ({
      code: l.code,
      label: l.label,
      supported: provider === "none" ? false : provider === "gemini" ? true : Boolean(l.whisper),
    })),
  });
}

function geminiPrompt(language: Language): string {
  return [
    "You transcribe short voice notes for a spaza shop owner in South Africa.",
    `The speaker is talking in ${language.gemini}.`,
    `Write "text": exactly what the speaker said, in ${language.gemini}, using normal ${language.gemini} spelling.`,
    'Do not translate the "text" field and do not add explanations.',
    'Write "english": a short, plain English version of what the owner meant.',
    "Keep shop words (bread, milk, airtime, credit), numbers and names as they are.",
    "If the audio is silent or you cannot make out words, return empty strings.",
    'Return only JSON in this shape: {"text":"...","english":"..."}',
  ].join("\n");
}

function parseGeminiText(raw: string): { text: string; english: string } {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    const json = JSON.parse(cleaned) as { text?: unknown; english?: unknown };
    return { text: String(json.text ?? "").trim(), english: String(json.english ?? "").trim() };
  } catch {
    // The model ignored the JSON instruction: treat the whole reply as the transcript.
    return { text: cleaned, english: "" };
  }
}

/**
 * Gemini's free tier answers 503 when demand spikes. A shop owner tapping the
 * mic shouldn't have to retry by hand, so try once more before giving up.
 */
async function geminiFetch(cfg: ReturnType<typeof config>, body: unknown): Promise<Response> {
  const url = `${cfg.base}/models/${cfg.model}:generateContent?key=${encodeURIComponent(cfg.key)}`;
  let lastFailure = "service";

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1_200));
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) return res;

      const detail = await res.text().catch(() => "");
      console.error("gemini transcription rejected", res.status, detail.slice(0, 400));
      if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error("key");
      lastFailure = res.status === 429 || res.status === 503 ? "busy" : "service";
    } catch (e) {
      if (e instanceof Error && e.message === "key") throw e;
      // Timeouts and dropped connections are worth one more try too.
      lastFailure = "service";
    }
  }

  throw new Error(lastFailure);
}

async function transcribeWithGemini(
  cfg: ReturnType<typeof config>,
  blob: Blob,
  language: Language,
): Promise<{ text: string; english: string }> {
  const data = Buffer.from(await blob.arrayBuffer()).toString("base64");
  const mime = (blob.type || "audio/wav").split(";")[0];
  // Transcription is not a reasoning task. Turn thinking off on Flash models so
  // the JSON answer can't be cut off by the token limit.
  const generationConfig: Record<string, unknown> = {
    temperature: 0,
    maxOutputTokens: 800,
    responseMimeType: "application/json",
  };
  if (/2\.5-flash|2\.5-pro|flash-latest/.test(String(cfg.model))) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }
  const body = {
    contents: [
      {
        role: "user",
        parts: [
          { text: geminiPrompt(language) },
          { inlineData: { mimeType: mime, data } },
        ],
      },
    ],
    generationConfig,
  };

  const res = await geminiFetch(cfg, body);

  const json = (await res.json().catch(() => null)) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  } | null;

  const parts = json?.candidates?.[0]?.content?.parts ?? [];
  const raw = parts.map((p) => String(p.text ?? "")).join("").trim();
  if (!raw) return { text: "", english: "" };
  return parseGeminiText(raw);
}

async function transcribeWithWhisper(
  cfg: ReturnType<typeof config>,
  blob: Blob,
  language: Language,
): Promise<{ text: string; english: string }> {
  const upstream = new FormData();
  upstream.append("file", blob, "voice.wav");
  upstream.append("model", String(cfg.model));
  if (language.whisper) upstream.append("language", language.whisper);
  if (process.env.STT_PROMPT) upstream.append("prompt", process.env.STT_PROMPT);

  const res = await fetch(`${cfg.base}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.key}` },
    body: upstream,
    signal: AbortSignal.timeout(55_000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("whisper transcription rejected", res.status, detail.slice(0, 400));
    throw new Error(res.status === 401 || res.status === 403 ? "key" : "service");
  }

  const json = (await res.json().catch(() => null)) as { text?: string } | null;
  return { text: String(json?.text ?? "").trim(), english: "" };
}

/**
 * Turns a voice recording into words (and a plain English meaning) for the
 * dashboard recorder. Audio is not stored: it goes straight to the provider.
 */
export async function POST(req: Request) {
  const cfg = config();
  if (!cfg.key) {
    return NextResponse.json(
      {
        error:
          "Voice transcription isn't switched on yet. Add a free GEMINI_API_KEY to .env.local (aistudio.google.com/apikey), then restart. You can type below meanwhile.",
        configured: false,
      },
      { status: 501 },
    );
  }

  const form = await req.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!audio || typeof (audio as Blob).arrayBuffer !== "function") {
    return NextResponse.json({ error: "No recording arrived. Please try again." }, { status: 400 });
  }

  const blob = audio as Blob;
  const language = findLanguage(String(form?.get("lang") ?? "en-ZA"));

  if (cfg.provider === "openai" && !language.whisper) {
    return NextResponse.json(
      {
        error: `Whisper can't hear ${language.label}. Switch the server to Gemini (set STT_PROVIDER=gemini and GEMINI_API_KEY), or type it below.`,
        configured: true,
      },
      { status: 422 },
    );
  }

  if (blob.size === 0) return NextResponse.json({ error: "The recording was empty. Please try again." }, { status: 400 });
  if (blob.size > MAX_BYTES) {
    return NextResponse.json({ error: "That recording is too long. Keep it under a minute." }, { status: 413 });
  }

  let result: { text: string; english: string };
  try {
    result = cfg.provider === "gemini"
      ? await transcribeWithGemini(cfg, blob, language)
      : await transcribeWithWhisper(cfg, blob, language);
  } catch (e) {
    const reason = e instanceof Error ? e.message : "service";
    console.error("voice transcription failed", e);
    if (reason === "key") {
      return NextResponse.json(
        { error: "The speech service rejected the key. Check GEMINI_API_KEY in .env.local (it must be a Google AI Studio key), then restart the server." },
        { status: 502 },
      );
    }
    if (reason === "busy") {
      return NextResponse.json(
        { error: "The free speech service is busy right now. Wait a few seconds and tap the mic again, or type below." },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: "The speech service didn't answer. Check the connection, or type below." },
      { status: 502 },
    );
  }

  const text = result.text.trim();
  if (!text) return NextResponse.json({ error: "I couldn't hear any words in that recording. Try again, or type below." }, { status: 422 });

  return NextResponse.json({ text, english: result.english, language: language.code, provider: cfg.provider });
}
