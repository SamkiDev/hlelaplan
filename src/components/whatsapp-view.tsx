"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { ChatMessage } from "@/lib/shop/types";
import { IconBack, IconCamera, IconClip, IconMore, IconPhone, IconSend, IconSmile, IconVideo, StatusIcons } from "./icons";
import { BrandMark } from "./brand-mark";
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

function PrototypeControl({ label, children }: { label: string; children: ReactNode }) {
  const description = `${label} unavailable in this prototype`;
  return <button className="wa-prototype-control" type="button" disabled title={description} aria-label={description}><span className="ic" aria-hidden="true">{children}</span></button>;
}

export function WhatsAppView() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<ChatMessage | null>(null);
  const [now, setNow] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [showDemo, setShowDemo] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);
  const lastCount = useRef(0);
  const sendingRef = useRef(false);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/messages", { cache: "no-store" }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => null) as { messages: ChatMessage[]; now: string } | null : null;
    if (!json || !Array.isArray(json.messages) || typeof json.now !== "string") {
      setLoadError("Shop messages could not be refreshed. Check your connection, then refresh messages.");
      setLoading(false);
      return null;
    }
    setMessages(json.messages);
    setNow(json.now);
    setLoadError(null);
    setLoading(false);
    return json;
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
    if (count !== lastCount.current) {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
    }
    lastCount.current = count;
  }, [messages, pending, busy]);

  async function send(text: string) {
    text = text.trim();
    if (!text || sendingRef.current) return false;
    sendingRef.current = true;
    const id = crypto.randomUUID();
    setPending({ id, from: "owner", text, trace: [], proactive: false, createdAt: now ?? new Date().toISOString() });
    setBusy(true);
    setSendNotice(null);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: text, requestId: id }) }).catch(() => null);
      const json = res?.ok ? await res.json().catch(() => null) : null;
      if (!json) {
        setSendNotice("This update could not be confirmed. Refresh messages and check the shop records before sending it again.");
        return false;
      }
      if (json.queued) {
        // Keep the existing workflow wait; an accepted message is not a confirmed shop change.
        let replyFound = false;
        for (let i = 0; i < 60; i++) {
          const data = await refresh();
          if (data) {
            const at = data.messages.findIndex((m) => m.id === id);
            if (at > -1) setPending(null);
            if (at > -1 && data.messages.slice(at + 1).some((m) => m.from === "agent")) {
              replyFound = true;
              break;
            }
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
        if (!replyFound) {
          setSendNotice("Your message was accepted, but its reply is not available yet. Refresh messages and check the shop records before sending it again.");
          return false;
        }
      } else {
        await refresh();
      }
      return true;
    } finally {
      setPending(null);
      setBusy(false);
      sendingRef.current = false;
    }
  }

  const sentTexts = new Set(messages.filter((m) => m.from === "owner").map((m) => m.text));
  const next = STEPS.findIndex((s) => !sentTexts.has(s.text));
  const shown = pending && !messages.some((message) => message.id === pending.id) ? [...messages, pending] : messages;

  return (
    <section className="phone shop-chat" aria-label="WhatsApp-style local test chat with HlelaPlan">
      <div className="statusbar" aria-hidden="true">
        <span>{now ? hhmm(now) : ""}</span>
        <StatusIcons />
      </div>
      <header className="chat-head shop-chat-header">
        <Link className="shop-chat-back" href="/dashboard" aria-label="Back to dashboard">
          <span className="ic" aria-hidden="true"><IconBack /></span>
        </Link>
        <div className="av"><BrandMark size={38} /></div>
        <div className="who">
          <b>HlelaPlan</b>
          <small>{busy ? "Checking your update…" : "Local test chat"}</small>
        </div>
        <div className="acts">
          <PrototypeControl label="Video calls"><IconVideo /></PrototypeControl>
          <PrototypeControl label="Voice calls"><IconPhone /></PrototypeControl>
          <PrototypeControl label="More options"><IconMore /></PrototypeControl>
        </div>
      </header>

      {loadError && <div className="chat-feedback" role="status"><p>{loadError}</p><button className="btn" type="button" onClick={() => { setLoading(true); void refresh(); }} disabled={loading}>{loading ? "Refreshing…" : "Refresh messages"}</button></div>}
      <div className="log" ref={logRef} role="log" aria-label="Shop messages" aria-live="polite" aria-relevant="additions text" aria-busy={loading}>
        <div className="daychip">Today</div>
        <div className="sysmsg chat-demo-disclosure">Frontend test · fictional shop. Customer delivery unavailable.</div>
        {loading && shown.length === 0 && <div className="chat-empty" role="status">Loading shop messages…</div>}
        {!loading && !loadError && shown.length === 0 && (
          <div className="chat-empty"><h2>Start with a shop update</h2><p>For example, “sold 2 bread”. Complete updates are recorded immediately. Read the reply to check what changed.</p><p>You can also run a scheduled check from Demo controls on the dashboard.</p></div>
        )}
        {shown.map((m) => (
          <div key={m.id} className={`msg ${m.from === "owner" ? "owner" : "bot"}${pending?.id === m.id ? " pending" : ""}`}>
            <span className="chat-speaker wa-sr-only">{m.from === "owner" ? "You" : "HlelaPlan"}</span>
            {m.proactive && <span className="auto">Scheduled shop check</span>}
            <RichText text={m.text} />
            {m.trace.length > 0 && (
              <details className="trace chat-trace">
                <summary>Agent steps</summary>
                <div className="chat-trace-tools">
                {m.trace.map((t, i) => (
                  <span key={i} className={`tool ${t.human ? "human" : t.ok ? "" : "fail"}`}>
                    {t.name}
                    {t.human ? " · Owner action" : t.ok ? " · Completed" : " · Not completed"}
                  </span>
                ))}
                </div>
              </details>
            )}
            <span className="time">
              {hhmm(m.createdAt)}
              {pending?.id === m.id && <span>Awaiting result</span>}
            </span>
          </div>
        ))}
      </div>

      {showDemo && (
        <details className="chat-examples">
          <summary>Example messages</summary>
          <p id="chat-examples-hint">Choose an example to review, then send.{draft.trim() ? " Clear your current message before choosing another example." : ""}</p>
        <div className="chips" aria-label="Example messages">
          {STEPS.map((s, i) => (
            <button key={s.text} type="button" className={`chip${sentTexts.has(s.text) ? " done" : ""}${i === next ? " next" : ""}`} aria-describedby="chat-examples-hint" onClick={() => { setDraft(s.text); composerRef.current?.focus(); }} disabled={busy || Boolean(draft.trim())}>
              <i>{s.hint}</i>
              {s.text}
            </button>
          ))}
        </div>
        </details>
      )}

      {sendNotice && <div className="chat-feedback" role="status"><p>{sendNotice}</p><div className="chat-feedback-actions"><button className="btn" type="button" onClick={() => void refresh()}>Refresh messages</button><Link className="btn" href="/dashboard">Check shop records</Link></div></div>}
      <form
        className="compose chat-compose"
        onSubmit={async (e) => {
          e.preventDefault();
          const text = draft;
          if (await send(text)) setDraft("");
        }}
      >
        <label className="chat-compose-label wa-sr-only" htmlFor="msg">Message to HlelaPlan</label>
        <div className="chat-compose-row">
        <div className="field">
          <PrototypeControl label="Emoji picker"><IconSmile /></PrototypeControl>
          <input ref={composerRef} id="msg" autoComplete="off" placeholder="Message" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} disabled={busy} aria-describedby="chat-compose-hint" />
          <PrototypeControl label="Attachments"><IconClip /></PrototypeControl>
          <PrototypeControl label="Camera"><IconCamera /></PrototypeControl>
        </div>
        <button type="submit" className="send" aria-label={busy ? "Checking update" : "Send message"} disabled={busy || !draft.trim()}>
          <span className="ic" aria-hidden="true"><IconSend /></span>
        </button>
        </div>
        <p className="chat-compose-hint wa-sr-only" id="chat-compose-hint">Complete updates are recorded immediately. Check the reply before sending another update.</p>
      </form>
    </section>
  );
}
