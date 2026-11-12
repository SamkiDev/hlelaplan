import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 25 * 1024 * 1024;

/** Whisper-style providers accept these; Sepedi and Tshivenda are left to auto-detect. */
const STT_LANGUAGES = new Set(["en", "af", "zu", "xh", "st", "tn", "ts", "ss", "nr", "sw"]);

function config() {
  const key = process.env.STT_API_KEY || process.env.OPENAI_API_KEY || "";
  const base = (process.env.STT_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.STT_MODEL || "whisper-1";
  return { key, base, model };
}

/** Lets the recorder show the right hint before the owner taps the mic. */
export async function GET() {
  const { key, model } = config();
  return NextResponse.json({ configured: Boolean(key), model: key ? model : null });
}

/**
 * Turns a voice recording into text for browsers without a speech engine.
 * Uses any OpenAI-compatible audio transcription endpoint. Nothing is stored: the
 * audio goes straight to the provider and only the words come back.
 */
export async function POST(req: Request) {
  const { key, base, model } = config();
  if (!key) {
    return NextResponse.json(
      {
        error:
          "Voice transcription isn't switched on for this server yet. Use Chrome or Edge on localhost, or add STT_API_KEY to .env.local. You can type below instead.",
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
  if (blob.size === 0) return NextResponse.json({ error: "The recording was empty. Please try again." }, { status: 400 });
  if (blob.size > MAX_BYTES) {
    return NextResponse.json({ error: "That recording is too long. Keep it under a minute." }, { status: 413 });
  }

  const requested = String(form?.get("lang") ?? "").split("-")[0].toLowerCase();
  const language = STT_LANGUAGES.has(requested) ? requested : "";

  const upstream = new FormData();
  upstream.append("file", blob, (audio as File).name || "voice.webm");
  upstream.append("model", model);
  if (language) upstream.append("language", language);
  if (process.env.STT_PROMPT) upstream.append("prompt", process.env.STT_PROMPT);

  let res: Response;
  try {
    res = await fetch(`${base}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: upstream,
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    console.error("voice transcription request failed", e);
    return NextResponse.json({ error: "The speech service didn't answer. Check the connection, or type below." }, { status: 502 });
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("voice transcription rejected", res.status, detail.slice(0, 400));
    return NextResponse.json({ error: "The speech service couldn't understand that recording. Try again, or type below." }, { status: 502 });
  }

  const json = (await res.json().catch(() => null)) as { text?: string } | null;
  const text = String(json?.text ?? "").trim();
  if (!text) return NextResponse.json({ error: "I couldn't hear any words in that recording. Try again, or type below." }, { status: 422 });
  return NextResponse.json({ text });
}
