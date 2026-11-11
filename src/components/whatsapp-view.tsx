"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/shop/types";
import { IconBack, IconCamera, IconClip, IconMore, IconPhone, IconSend, IconSmile, IconTicks, IconVideo, StatusIcons } from "./icons";
import { RichText } from "./rich-text";

/** Owner messages for the demo, in story order. The proactive moments come from the dashboard's demo clock. */
const STEPS = [
  { text: "Yebo, send it", hint: "Approve" },
  { text: "Lerato uthathe izinkwa ezimbili ngesikweletu", hint: "Credit" },
  { text: "Sipho paid R54", hint: "Payment" },
  { text: "Today: bread 6, milk 6, cooldrink 10", hint: "Closing" },
  { text: "What must I buy tomorrow? I have R600", hint: "Wholesaler" },
  { text: "Who owes me?", hint: "Credit book" },
];

const TZ = "Africa/Johannesburg";
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });

export function WhatsAppView() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<ChatMessage | null>(null);
  const [now, setNow] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [showDemo, setShowDemo] = useState(true);
  const logRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/messages", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const json = (await res.json()) as { messages: ChatMessage[]; now: string };
    setMessages(json.messages);
    setNow(json.now);
  }, []);

  // Poll so autopilot messages (started from the dashboard's demo clock) appear on the phone by themselves.
  useEffect(() => {
    setShowDemo(!new URLSearchParams(window.location.search).has("clean"));
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    const count = messages.length + (pending ? 1 : 0);
    if (count !== lastCount.current) logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
    lastCount.current = count;
  }, [messages, pending, busy]);

  async function send(text: string) {
    text = text.trim();
    if (!text || busy) return;
    const id = crypto.randomUUID();
    setPending({ id, from: "owner", text, trace: [], proactive: false, createdAt: now ?? new Date().toISOString() });
    setBusy(true);
    const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: text, requestId: id }) }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => null) : null;
    if (json?.queued) {
      // The workflow engine is handling it: wait (up to a minute) until the reply shows up.
      for (let i = 0; i < 60; i++) {
        const r = await fetch("/api/messages", { cache: "no-store" }).catch(() => null);
        const data = r?.ok ? ((await r.json()) as { messages: ChatMessage[]; now: string }) : null;
        if (data) {
          setMessages(data.messages);
          setNow(data.now);
          const at = data.messages.findIndex((m) => m.id === id);
          if (at > -1) setPending(null);
          if (at > -1 && data.messages.slice(at + 1).some((m) => m.from === "agent")) break;
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
    } else {
      await refresh();
    }
    setPending(null);
    setBusy(false);
  }

  const sentTexts = new Set(messages.filter((m) => m.from === "owner").map((m) => m.text));
  const next = STEPS.findIndex((s) => !sentTexts.has(s.text));
  const shown = pending ? [...messages, pending] : messages;

  return (
    <section className="phone" aria-label="WhatsApp chat with HlelaPlan">
      <div className="statusbar" aria-hidden="true">
        <span>{now ? hhmm(now) : ""}</span>
        <StatusIcons />
      </div>
      <div className="chat-head">
        <span className="ic" aria-hidden="true"><IconBack /></span>
        <div className="av" aria-hidden="true">H</div>
        <div className="who">
          <b>HlelaPlan</b>
          <small>{busy ? "typing…" : "online"}</small>
        </div>
        <div className="acts" aria-hidden="true">
          <span className="ic"><IconVideo /></span>
          <span className="ic"><IconPhone /></span>
          <span className="ic"><IconMore /></span>
        </div>
      </div>

      <div className="log" ref={logRef} aria-live="polite">
        <div className="daychip">Today</div>
        <div className="sysmsg">Demo WhatsApp view. The same assistant answers on real WhatsApp once the Twilio number is connected.</div>
        {shown.length === 0 && (
          <div className="sysmsg">No messages yet. Move the demo clock to 07:00 on the dashboard and HlelaPlan will check in by itself, or send a message below.</div>
        )}
        {shown.map((m) => (
          <div key={m.id} className={`msg ${m.from === "owner" ? "owner" : "bot"}${pending?.id === m.id ? " pending" : ""}`}>
            {m.proactive && <span className="auto">Autopilot · sent on its own</span>}
            <RichText text={m.text} />
            {m.trace.length > 0 && (
              <div className="trace">
                <span className="lbl">Agent steps</span>
                {m.trace.map((t, i) => (
                  <span key={i} className={`tool ${t.human ? "human" : t.ok ? "" : "fail"}`}>
                    {t.name}
                    {t.human ? "" : t.ok ? " ✓" : " ✗"}
                  </span>
                ))}
              </div>
            )}
            <span className="time">
              {hhmm(m.createdAt)}
              {m.from === "owner" && <span className="ic" aria-label="Read"><IconTicks /></span>}
            </span>
          </div>
        ))}
      </div>

      {showDemo && (
        <div className="chips" aria-label="Demo messages">
          <span className="lbl">Demo</span>
          {STEPS.map((s, i) => (
            <button key={s.text} type="button" className={`chip${sentTexts.has(s.text) ? " done" : ""}${i === next ? " next" : ""}`} onClick={() => send(s.text)} disabled={busy}>
              <i>{s.hint}</i>
              {s.text}
            </button>
          ))}
        </div>
      )}

      <form
        className="compose"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
          setDraft("");
        }}
      >
        <div className="field">
          <span className="ic" aria-hidden="true"><IconSmile /></span>
          <input id="msg" autoComplete="off" placeholder="Message" aria-label="Message" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} />
          <span className="ic" aria-hidden="true"><IconClip /></span>
          <span className="ic" aria-hidden="true"><IconCamera /></span>
        </div>
        <button type="submit" className="send" aria-label="Send" disabled={busy}>
          <IconSend />
        </button>
      </form>
    </section>
  );
}
