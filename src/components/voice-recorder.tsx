"use client";

import { useEffect, useRef, useState } from "react";
import { IconMic, IconPlay, IconStop } from "./icons";
import { RichText } from "./rich-text";

/* eslint-disable @typescript-eslint/no-explicit-any */

const LANGS = [
  { code: "en-ZA", label: "English", stt: "en" },
  { code: "zu-ZA", label: "isiZulu", stt: "zu" },
  { code: "nso-ZA", label: "Sepedi", stt: "nso" },
  { code: "ve-ZA", label: "Tshivenda", stt: "ve" },
  { code: "af-ZA", label: "Afrikaans", stt: "af" },
];

type Phase = "idle" | "starting" | "recording" | "transcribing" | "review" | "sending";
type Turn = { who: "you" | "bot"; text: string; tools?: string[] };

/** WhatsApp/markdown marks read out loud as noise, so strip them before speaking. */
function plain(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_~`#>]/g, "")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .replace(/\s*\n+\s*/g, ". ")
    .replace(/\.{2,}/g, ".")
    .trim();
}

function mmss(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * MediaRecorder gives us webm/opus, which speech services don't all accept.
 * Decode it here and re-encode a small 16 kHz mono WAV, so the upload is
 * predictable on every browser and every provider.
 */
async function toWav(blob: Blob): Promise<Blob> {
  const w = window as any;
  const AudioCtx = w.AudioContext ?? w.webkitAudioContext;
  const Offline = w.OfflineAudioContext ?? w.webkitOfflineAudioContext;
  if (!AudioCtx || !Offline) throw new Error("no audio context");
  const ctx = new AudioCtx();
  try {
    const decoded: AudioBuffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    const rate = 16000;
    const frames = Math.max(1, Math.ceil(decoded.duration * rate));
    const offline = new Offline(1, frames, rate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered: AudioBuffer = await offline.startRendering();
    const pcm = rendered.getChannelData(0);
    const buffer = new ArrayBuffer(44 + pcm.length * 2);
    const view = new DataView(buffer);
    const tag = (at: number, text: string) => {
      for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
    };
    tag(0, "RIFF");
    view.setUint32(4, 36 + pcm.length * 2, true);
    tag(8, "WAVE");
    tag(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    tag(36, "data");
    view.setUint32(40, pcm.length * 2, true);
    for (let i = 0, at = 44; i < pcm.length; i++, at += 2) {
      const sample = Math.max(-1, Math.min(1, pcm[i]));
      view.setInt16(at, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return new Blob([buffer], { type: "audio/wav" });
  } finally {
    void ctx.close();
  }
}

function getSpeechRecognition(): any | null {
  if (typeof window === "undefined") return null;
  const w = window as any;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * A recorder-style front door for the shop owner: one big button, speak, check the words,
 * send. Replies can be read out loud, so the owner never has to read a screen.
 *
 * Transcription uses the browser's speech engine where it exists (Chrome/Edge on
 * localhost or HTTPS). Elsewhere the audio is posted to /api/voice/transcribe, which
 * uses a server speech-to-text provider when one is configured.
 */
export function VoiceRecorder({ onChanged }: { onChanged?: () => void }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [lang, setLang] = useState(LANGS[0]);
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [draft, setDraft] = useState("");
  const [draftDirty, setDraftDirty] = useState(false);
  const [english, setEnglish] = useState("");
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [speakOn, setSpeakOn] = useState(true);
  const [caps, setCaps] = useState({
    checked: false,
    secure: true,
    speech: false,
    recorder: false,
    tts: false,
    server: false,
    provider: null as string | null,
    serverChecked: false,
  });

  const phaseRef = useRef<Phase>("idle");
  const transcriptRef = useRef("");
  const finalRef = useRef("");
  const englishRef = useRef("");
  const errorRef = useRef<string | null>(null);
  const recRef = useRef<any>(null);
  const timerRef = useRef<number | null>(null);
  const startedRef = useRef(0);
  const speakOnRef = useRef(true);

  function go(next: Phase) {
    phaseRef.current = next;
    setPhase(next);
  }

  function problem(message: string | null) {
    errorRef.current = message;
    setError(message);
  }

  function remember(text: string, final = false) {
    transcriptRef.current = text;
    if (final) finalRef.current = text;
    setTranscript(text);
  }

  function rememberEnglish(text: string) {
    englishRef.current = text;
    setEnglish(text);
  }

  function resetReview() {
    setDraft("");
    setDraftDirty(false);
    rememberEnglish("");
    remember("");
    finalRef.current = "";
    problem(null);
  }

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  function startTimer() {
    clearTimer();
    startedRef.current = Date.now();
    setSeconds(0);
    timerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedRef.current) / 1000);
      setSeconds(elapsed);
      if (elapsed >= 60) stopListening();
    }, 250);
  }

  // Work out what this browser can do, and whether the server has a speech-to-text provider.
  // The browser engine is checked, but never trusted for local languages: it silently
  // transcribes them as English. A configured server engine is always preferred.
  useEffect(() => {
    const w = window as any;
    const speech = Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
    const recorder = typeof w.MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
    setCaps((c) => ({ ...c, checked: true, secure: Boolean(w.isSecureContext), speech, recorder, tts: "speechSynthesis" in w }));

    if (!recorder) {
      setCaps((c) => ({ ...c, serverChecked: true }));
      return;
    }
    fetch("/api/voice/transcribe", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) =>
        setCaps((c) => ({
          ...c,
          server: Boolean(j?.configured),
          provider: (j?.provider as string | null | undefined) ?? null,
          serverChecked: true,
        })),
      )
      .catch(() => setCaps((c) => ({ ...c, serverChecked: true })));
  }, []);

  useEffect(() => () => {
    clearTimer();
    if (recRef.current) {
      try { recRef.current.abort?.(); } catch { /* already stopped */ }
    }
  }, []);

  useEffect(() => {
    speakOnRef.current = speakOn;
    if (!speakOn && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, [speakOn]);

  function speak(text: string) {
    if (!("speechSynthesis" in window)) return;
    const clean = plain(text);
    if (!clean) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    const want = lang.code.toLowerCase();
    const voices = window.speechSynthesis.getVoices();
    const voice =
      voices.find((v) => v.lang.toLowerCase() === want) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(want.slice(0, 2))) ??
      voices.find((v) => v.lang.toLowerCase().startsWith("en"));
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = lang.code;
    }
    u.rate = 0.98;
    u.pitch = 1;
    window.speechSynthesis.speak(u);
  }

  /** Settle whatever was heard and show it for checking before it changes the shop. */
  function finishListening() {
    if (!["starting", "recording", "transcribing"].includes(phaseRef.current)) return;
    clearTimer();
    const active = recRef.current;
    recRef.current = null;
    try { active?.abort?.(); } catch { /* already stopped */ }
    const text = (finalRef.current || transcriptRef.current).trim();
    if (text) {
      setDraft(text);
      setDraftDirty(false);
      problem(null);
      go("review");
    } else {
      go("idle");
      if (!errorRef.current) problem("I didn't catch any words. Tap the mic and try again, or type it below.");
    }
  }

  function stopListening() {
    clearTimer();
    const rec = recRef.current;
    if (!rec) {
      finishListening();
      return;
    }
    if (typeof MediaRecorder !== "undefined" && rec instanceof MediaRecorder) go("transcribing");
    try { rec.stop(); } catch { /* already stopped */ }
    if (rec instanceof MediaRecorder) return;
    // The speech engine calls onend shortly after stop; it settles the transcript there.
    window.setTimeout(() => finishListening(), 1200);
  }

  async function startFallbackRecorder() {
    if (!caps.recorder) {
      problem("This browser can't record sound. Use Chrome or Edge, or type it below.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
      const mr = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      recRef.current = mr;
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        recRef.current = null;
        const raw = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
        let blob = raw;
        try {
          blob = await toWav(raw);
        } catch {
          // If the browser can't decode its own recording, send it as-is and let the server try.
        }
        await transcribe(blob);
      };
      resetReview();
      go("recording");
      startTimer();
      mr.start();
    } catch (err: any) {
      const name = err?.name;
      problem(
        name === "NotAllowedError" || name === "SecurityError"
          ? "The microphone is blocked. Allow it in your browser settings, then try again — or type it below."
          : name === "NotFoundError"
            ? "I couldn't find a microphone on this device. You can type it below."
            : "I couldn't start recording. Try again, or type it below.",
      );
      go("idle");
    }
  }

  async function transcribe(blob: Blob) {
    if (!blob.size) {
      go("idle");
      problem("The recording was empty. Tap the mic and try again.");
      return;
    }
    try {
      const body = new FormData();
      body.append("audio", blob, "voice.webm");
      body.append("lang", lang.stt);
      const res = await fetch("/api/voice/transcribe", { method: "POST", body });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.text) {
        problem(json?.error ?? "I couldn't turn that recording into words. Please type it below.");
        go("idle");
        return;
      }
      remember(String(json.text));
      finalRef.current = String(json.text);
      rememberEnglish(String(json.english ?? ""));
      setDraft(String(json.text));
      setDraftDirty(false);
      go("review");
    } catch {
      problem("I couldn't send the recording. Check the connection, or type it below.");
      go("idle");
    }
  }

  function startListening() {
    problem(null);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (!caps.checked) return;
    if (!caps.secure) {
      problem("The mic only works on a secure page (HTTPS or localhost). You can still type below — on a phone, tap the microphone key on your keyboard.");
      return;
    }
    // A configured server engine hears all five languages; the browser engine does not.
    if (caps.server) {
      void startFallbackRecorder();
      return;
    }

    const SR = getSpeechRecognition();
    if (!SR) {
      if (caps.recorder) {
        problem("This browser can't turn speech into words, and the server voice isn't switched on. Add a free GEMINI_API_KEY, or type below.");
      } else {
        problem("This browser can't record sound. Use Chrome or Edge, or type it below.");
      }
      return;
    }
    try {
      const rec = new SR();
      rec.lang = lang.code;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onstart = () => go("recording");
      rec.onresult = (event: any) => {
        let interim = "";
        let final = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) final += result[0].transcript;
          else interim += result[0].transcript;
        }
        if (final) finalRef.current = `${finalRef.current} ${final}`.trim();
        remember(`${finalRef.current} ${interim}`.trim());
      };
      rec.onerror = (event: any) => {
        clearTimer();
        if (event?.error === "not-allowed" || event?.error === "service-not-allowed") {
          problem("The microphone is blocked. Allow it in your browser settings, then try again — or type below.");
        } else if (event?.error === "no-speech") {
          problem("I didn't hear anything. Tap the mic and speak a little louder.");
        } else if (event?.error === "network") {
          problem("The browser's speech service couldn't be reached. Check the connection, or type below.");
        } else if (event?.error === "language-not-supported") {
          problem(`This device doesn't have a voice for ${lang.label} yet. Try English, or type it below.`);
        } else if (event?.error === "audio-capture") {
          problem("I couldn't find a microphone. Plug one in or check your sound settings, then try again.");
        } else if (event?.error !== "aborted") {
          problem("The mic stopped unexpectedly. Try again, or type below.");
        }
      };
      rec.onend = () => finishListening();
      recRef.current = rec;
      rememberEnglish("");
      remember("");
      finalRef.current = "";
      setDraftDirty(false);
      go("starting");
      startTimer();
      rec.start();
    } catch {
      problem("The mic didn't start. Try again, or type below.");
      go("idle");
    }
  }

  function toggleRecording() {
    if (phaseRef.current === "recording" || phaseRef.current === "starting") stopListening();
    else if (phaseRef.current !== "sending" && phaseRef.current !== "transcribing") startListening();
  }

  async function send(text: string, opts?: { display?: string; english?: string }) {
    text = text.trim();
    if (!text || phaseRef.current === "sending") return;
    problem(null);
    go("sending");
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();

    const requestId = crypto.randomUUID();
    const shown = (opts?.display ?? text).trim() || text;
    setTurns((all) => [...all, { who: "you", text: shown }]);

    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, requestId }),
    }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => null) : null;
    if (!json) {
      setTurns((all) => all.slice(0, -1));
      problem("I couldn't reach the shop just now. Check the connection and try again.");
      go("review");
      return;
    }

    let reply: any = json.reply ?? null;
    if (json.queued) {
      // The workflow engine is handling it: wait for the saved reply to show up.
      reply = null;
      for (let i = 0; i < 60 && !reply; i++) {
        const r = await fetch("/api/messages", { cache: "no-store" }).catch(() => null);
        const data = r?.ok ? await r.json().catch(() => null) : null;
        const all: any[] = data?.messages ?? [];
        const at = all.findIndex((m) => m.id === requestId);
        if (at > -1) reply = all.slice(at + 1).find((m) => m.from === "agent") ?? null;
        if (!reply) await new Promise((r) => setTimeout(r, 1000));
      }
    }

    if (!reply) {
      problem("I sent it, but the reply is taking a while. It will appear on the WhatsApp page.");
      setDraft("");
      setDraftDirty(false);
      rememberEnglish("");
      go("idle");
      onChanged?.();
      return;
    }

    const replyText = String(reply.text ?? reply.reply ?? "");
    const tools = (reply.trace ?? [])
      .filter((t: any) => t.ok && !t.human)
      .map((t: any) => String(t.name));
    setTurns((all) => [...all, { who: "bot", text: replyText, tools }]);
    setDraft("");
    setDraftDirty(false);
    rememberEnglish("");
    remember("");
    finalRef.current = "";
    go("idle");
    if (speakOnRef.current) speak(replyText);
    onChanged?.();
  }

  const busy = phase === "sending" || phase === "transcribing";
  const recording = phase === "recording" || phase === "starting";
  const status =
    phase === "starting"
      ? { title: "Opening the mic…", hint: "Say what changed at the shop." }
      : phase === "recording"
        ? { title: "I'm listening…", hint: "Tap the square when you're done. I'll show you the words." }
        : phase === "transcribing"
          ? { title: "Writing it down…", hint: "Just a moment." }
          : phase === "sending"
            ? { title: "Working on it…", hint: "I'm updating stock, credit and the books." }
            : phase === "review"
              ? { title: "Did I hear you right?", hint: "Fix any words, then send it to me." }
              : { title: "Tap the mic and talk", hint: "Tell me what you sold, who took credit, or what came in." };

  return (
    <section className={`voice${recording ? " live" : ""}`} aria-label="Talk to HlelaPlan">
      <header className="voice-top">
        <div className="voice-head">
          <span className="voice-kicker">Voice</span>
          <h2>Talk to HlelaPlan</h2>
          <p>Speak in your language. I'll write it down, check it with you, then update the shop.</p>
        </div>
        {caps.tts && (
          <label className="voice-speak">
            <input type="checkbox" checked={speakOn} onChange={(e) => setSpeakOn(e.target.checked)} />
            Read replies out loud
          </label>
        )}
      </header>

      <div className="voice-langs" role="group" aria-label="Language">
        {LANGS.map((l) => (
          <button
            key={l.code}
            type="button"
            className={l.code === lang.code ? "on" : ""}
            onClick={() => setLang(l)}
            disabled={recording || busy}
            aria-pressed={l.code === lang.code}
          >
            {l.label}
          </button>
        ))}
      </div>

      {caps.checked && (
        <p className="voice-engine">
          <span className={`voice-dot${caps.server ? " ok" : caps.speech ? "" : " bad"}`} />
          {caps.server ? (
            <>
              Server voice{caps.provider === "gemini" ? " · Gemini" : caps.provider === "openai" ? " · Whisper" : ""}
              {caps.provider === "openai" ? " · English and Afrikaans only" : " · all five languages"}
            </>
          ) : caps.speech ? (
            <>Browser voice · English and Afrikaans only</>
          ) : (
            <>No voice engine yet</>
          )}
        </p>
      )}

      <div className={`voice-stage ${phase}`}>
        <button
          type="button"
          className="voice-mic"
          onClick={toggleRecording}
          disabled={phase === "sending"}
          aria-label={recording ? "Stop recording" : "Start recording"}
        >
          {recording ? <IconStop /> : <IconMic />}
        </button>
        <div className="voice-status" aria-live="polite">
          <b>{status.title}</b>
          <span>{status.hint}</span>
        </div>
        {recording && <span className="voice-timer">{mmss(seconds)}</span>}
      </div>

      {recording && transcript && <p className="voice-transcript" aria-live="polite">{transcript}</p>}

      {phase === "review" && (
        <form
          className="voice-review"
          onSubmit={(e) => {
            e.preventDefault();
            const spoken = draft.trim();
            if (!spoken) return;
            // The shop agent understands English best, so send the English meaning
            // when the owner has not corrected the transcript, but show what was said.
            const outgoing = !draftDirty && englishRef.current ? englishRef.current : spoken;
            void send(outgoing, { display: spoken });
          }}
        >
          <label htmlFor="voice-heard">I heard</label>
          <textarea
            id="voice-heard"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setDraftDirty(true);
            }}
            rows={2}
            maxLength={1000}
            autoFocus
          />
          {english && english.toLowerCase() !== draft.trim().toLowerCase() && (
            <p className="voice-meaning"><b>In English:</b> {english}</p>
          )}
          <div className="voice-actions">
            <button type="submit" className="btn primary" disabled={!draft.trim()}>Send to HlelaPlan</button>
            <button type="button" className="btn" onClick={startListening}>Record again</button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                resetReview();
                go("idle");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && <p className="voice-notice bad" role="alert">{error}</p>}

      {caps.checked && !caps.secure && (
        <p className="voice-notice">
          The mic needs a secure page. Open this dashboard on the laptop at <b>localhost:3000</b>, or put it behind HTTPS for the phone.
          On the phone you can tap the microphone key on your keyboard and talk into the box below.
        </p>
      )}
      {caps.checked && caps.serverChecked && !caps.server && (
        <p className="voice-notice">
          Local languages need the server voice. Add a free <b>GEMINI_API_KEY</b> to <code>.env.local</code>{" "}
          (get one at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>),
          then restart the server. Until then this browser can only hear English and Afrikaans — and it may still guess wrong.
        </p>
      )}
      {caps.checked && caps.server && caps.provider === "openai" && !["en-ZA", "af-ZA"].includes(lang.code) && (
        <p className="voice-notice">
          Whisper can't hear {lang.label}. Set <b>STT_PROVIDER=gemini</b> and add <b>GEMINI_API_KEY</b> for the local languages, or type below.
        </p>
      )}
      {caps.checked && caps.secure && !caps.recorder && !caps.speech && (
        <p className="voice-notice">
          This browser can't record sound or turn speech into words. Chrome or Edge on localhost works best. You can always type below.
        </p>
      )}

      {turns.length > 0 && (
        <div className="voice-chat" aria-live="polite">
          {turns.map((turn, i) => (
            <div key={i} className={`voice-turn ${turn.who}`}>
              <span className="voice-who">{turn.who === "you" ? "You said" : "HlelaPlan"}</span>
              <p><RichText text={turn.text} /></p>
              {turn.who === "bot" && !!turn.tools?.length && (
                <div className="voice-tools">
                  {turn.tools.map((t) => <span key={t} className="tool">{t} ✓</span>)}
                </div>
              )}
              {turn.who === "bot" && caps.tts && (
                <button type="button" className="btn ghost" onClick={() => speak(turn.text)} aria-label="Play this reply out loud">
                  <IconPlay /> Play
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <form
        className="voice-type"
        onSubmit={(e) => {
          e.preventDefault();
          const text = typed.trim();
          setTyped("");
          void send(text);
        }}
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="Or type it here"
          aria-label="Or type your message"
          maxLength={1000}
          disabled={busy}
        />
        <button type="submit" className="btn" disabled={!typed.trim() || busy}>Send</button>
      </form>
    </section>
  );
}
