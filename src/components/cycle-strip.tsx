"use client";

import React, { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/shop/types";

/**
 * Recorded activity from message traces and the autopilot log.
 * Tool outcomes and the agent's reported reply are shown separately.
 */

interface AutopilotEvent {
  id: string;
  createdAt: string;
  time: string;
  trigger: string;
  reasoning: string;
  actions: string[];
}

interface Cycle {
  id: string;
  kind: "autopilot" | "reply";
  time: string;
  notice: string;
  decide: string;
  act: { name: string; ok: boolean }[];
  check: { ok: boolean; text: string };
  tell: string;
  waiting: boolean;
}

const TRIGGER_NOTICE: Record<string, string> = {
  morning_briefing: "The clock hit opening time",
  overdue_credit: "A debt met the configured overdue threshold",
  power_warning: "A simulated power interruption is approaching",
  closing_cashup: "Closing time, and today's sales are in",
  closing_nudge: "Closing time, but no sales reported yet",
};

const TOOL_INTENT: Record<string, string> = {
  record_sales: "record today's sales",
  record_stock_count: "work out sales from what's left",
  receive_stock: "add a delivery to stock",
  record_credit: "write credit in the book",
  record_credit_payment: "record a payment",
  get_credit_book: "check who owes money",
  draft_credit_reminder: "draft a payment reminder",
  approve_credit_reminder: "approve the reminder",
  get_daily_summary: "do the cash-up",
  get_restock_list: "build the wholesaler list",
  get_low_stock: "check for low stock",
  get_inventory: "check stock levels",
  get_products: "look up products",
  get_power_schedule: "check the power schedule",
  create_power_alert: "prepare a power alert",
};
const WRITES = new Set(["record_sales", "record_stock_count", "receive_stock", "record_credit", "record_credit_payment", "draft_credit_reminder", "approve_credit_reminder", "create_power_alert"]);

const TZ = "Africa/Johannesburg";
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });
const plain = (s: string) => s.replace(/\*\*|_/g, "").replace(/^[->]\s*/, "").trim();
const firstLine = (s: string) => plain(s.split("\n").find((l) => l.trim()) ?? "");
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Builds the loop for each agent message from the shared conversation and the autopilot log. */
export function buildCycles(messages: ChatMessage[], events: AutopilotEvent[]): Cycle[] {
  return messages
    .map((m, i): Cycle | null => {
      if (m.from !== "agent") return null;
      const outcomes = m.trace.filter((t) => !t.human);
      const tools = outcomes.map((t) => t.name);
      const failed = outcomes.filter((t) => !t.ok).length;
      const writes = outcomes.filter((t) => t.ok && WRITES.has(t.name)).length;
      const reads = outcomes.filter((t) => t.ok && !WRITES.has(t.name)).length;
      const writeReport = `${writes} write tool${writes === 1 ? "" : "s"} reported success`;
      const check = failed
        ? {
            ok: false,
            text: writes
              ? `Partial success: ${writeReport}; ${failed} tool${failed === 1 ? "" : "s"} failed.`
              : `Tool failure. No successful write is recorded in this trace${reads ? `; ${reads} read tool${reads === 1 ? "" : "s"} reported success` : ""}.`,
          }
        : { ok: true, text: writes
            ? `${writeReport}.`
            : reads
              ? `${reads} read tool${reads === 1 ? "" : "s"} reported success. No write tool reported success.`
              : "No tool outcomes were recorded." };
      const waiting = /Yebo, send it/.test(m.text);

      if (m.proactive) {
        const ev = events.find((e) => e.createdAt === m.createdAt && e.actions.join() === tools.join()) ?? events.find((e) => e.createdAt === m.createdAt);
        return {
          id: m.id,
          kind: "autopilot",
          time: hhmm(m.createdAt),
          notice: ev ? `${TRIGGER_NOTICE[ev.trigger] ?? "Autopilot check"} (${ev.time})` : "Autopilot check",
          decide: ev?.reasoning ?? "No event reason was recorded",
          act: outcomes,
          check,
          tell: clip(firstLine(m.text), 90),
          waiting,
        };
      }
      const asked = [...messages.slice(0, i)].reverse().find((x) => x.from === "owner");
      const main = tools.find((t) => WRITES.has(t)) ?? tools[0];
      return {
        id: m.id,
        kind: "reply",
        time: hhmm(m.createdAt),
        notice: asked ? `Thandi wrote: "${clip(asked.text, 60)}"` : "A message from Thandi",
        decide: main ? `Tool purpose: ${TOOL_INTENT[main] ?? main}` : "No tool choice was recorded",
        act: outcomes,
        check,
        tell: clip(firstLine(m.text), 90),
        waiting,
      };
    })
    .filter((c): c is Cycle => c !== null);
}

const STEPS = ["Request", "Tool choice", "Actions", "Shop records", "Reported reply"] as const;
const STEP_MS = 650;

export function CycleStrip({ messages, events, reduceMotion = false }: { messages: ChatMessage[]; events: AutopilotEvent[]; reduceMotion?: boolean }) {
  const cycles = buildCycles(messages, events);
  const latest = cycles[cycles.length - 1];
  const [shownId, setShownId] = useState<string | null>(null);
  const [step, setStep] = useState<number>(STEPS.length); // how many steps are lit
  const queue = useRef<string[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestId = useRef<string | null>(latest?.id ?? null);
  const manualReduced = useRef(reduceMotion);
  latestId.current = latest?.id ?? null;
  manualReduced.current = reduceMotion;

  function revealLatest() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    queue.current = [];
    setShownId(latestId.current);
    setStep(STEPS.length);
  }

  function reduced() {
    return manualReduced.current || (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  // Queue every new cycle so several autopilot messages at once each get their turn.
  useEffect(() => {
    const ids = cycles.map((c) => c.id);
    if (seen.current === null) {
      seen.current = new Set(ids);
      setShownId(latest?.id ?? null);
      return;
    }
    const fresh = ids.filter((id) => !seen.current!.has(id));
    fresh.forEach((id) => seen.current!.add(id));
    if (!fresh.length) return;
    queue.current.push(...fresh);
    if (!timer.current) playNext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycles.map((c) => c.id).join()]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Changing the manual preference cancels any queued reveal and shows current facts.
  useEffect(() => {
    revealLatest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduceMotion]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => { if (media.matches) revealLatest(); };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function playNext() {
    if (reduced()) {
      revealLatest();
      return;
    }
    const id = queue.current.shift();
    if (!id) {
      timer.current = null;
      return;
    }
    setShownId(id);
    setStep(0);
    let s = 0;
    const tick = () => {
      if (reduced()) {
        revealLatest();
        return;
      }
      s += 1;
      setStep(s);
      timer.current = setTimeout(s < STEPS.length ? tick : playNext, s < STEPS.length ? STEP_MS : 1800);
    };
    timer.current = setTimeout(tick, 250);
  }

  const c = cycles.find((x) => x.id === shownId) ?? latest;

  return (
    <div className="panel wide cycle-panel">
      <h3>
        Recorded agent steps <small>{c ? `${c.kind === "autopilot" ? "Autopilot" : "Reply to Thandi"} · ${c.time}` : "recorded activity"}</small>
      </h3>
      {!c ? (
        <div className="empty">Recorded activity will appear here: the request, tools called, reported tool outcomes and the reply to Thandi.</div>
      ) : (
        <>
          <ol className="cycle">
            {STEPS.map((name, i) => {
              const state = i < step ? "done" : i === step ? "now" : "todo";
              const body =
                name === "Request" ? c.notice :
                name === "Tool choice" ? c.decide :
                name === "Shop records" ? c.check.text :
                name === "Reported reply" ? c.tell : "";
              return (
                <li key={name} className={`step ${state}${name === "Shop records" && !c.check.ok && state === "done" ? " refused" : ""}`}>
                  <span className="n">{i + 1}</span>
                  <b>{name}</b>
                  {name === "Actions" ? (
                    <span className="tools">{c.act.length ? c.act.map((t, k) => <span key={k} className="tool">{t.name} · {t.ok ? "OK" : "Failed"}</span>) : <span className="muted">No tool calls recorded</span>}</span>
                  ) : (
                    <span className="txt">{body}</span>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="cycle-foot">
            {step < STEPS.length
              ? "Showing recorded steps…"
              : c.waiting
                ? "Waiting for approval. Customer delivery is unavailable."
                : !c.check.ok
                  ? "Review the recorded outcomes and the reported reply."
                  : "Recorded outcomes shown."}
          </p>
        </>
      )}
    </div>
  );
}
