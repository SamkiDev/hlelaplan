"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/shop/types";

/**
 * "How HlelaPlan thinks": shows the agent loop (Notice → Decide → Act → Check → Tell)
 * for the latest thing it did, lighting up one step at a time when something new happens.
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
  act: string[];
  check: { ok: boolean; text: string };
  tell: string;
  waiting: boolean;
}

const TRIGGER_NOTICE: Record<string, string> = {
  morning_briefing: "The clock hit opening time",
  overdue_credit: "A customer's debt passed 7 days",
  power_warning: "A power cut is 2 hours away",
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
      const tools = m.trace.filter((t) => !t.human).map((t) => t.name);
      const failed = m.trace.find((t) => !t.ok && !t.human);
      const writes = tools.filter((t) => WRITES.has(t)).length;
      const check = failed
        ? { ok: false, text: clip(firstLine(m.text.replace(/^\*\*I didn't change anything\.\*\*\s*/, "")) || "Refused, nothing changed", 70) }
        : tools.length
          ? { ok: true, text: writes ? `Database confirmed ${writes} change${writes === 1 ? "" : "s"}` : "Read live shop data, nothing changed" }
          : { ok: true, text: "Nothing to change" };
      const waiting = /Yebo, send it/.test(m.text);

      if (m.proactive) {
        const ev = events.find((e) => e.createdAt === m.createdAt && e.actions.join() === tools.join()) ?? events.find((e) => e.createdAt === m.createdAt);
        return {
          id: m.id,
          kind: "autopilot",
          time: hhmm(m.createdAt),
          notice: ev ? `${TRIGGER_NOTICE[ev.trigger] ?? "Autopilot check"} (${ev.time})` : "Autopilot check",
          decide: ev?.reasoning ?? "Something needs Thandi's attention",
          act: tools,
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
        decide: main ? `She wants to ${TOOL_INTENT[main] ?? main}` : "Not enough detail, so ask her a question",
        act: tools,
        check,
        tell: clip(firstLine(m.text), 90),
        waiting,
      };
    })
    .filter((c): c is Cycle => c !== null);
}

const STEPS = ["Notice", "Decide", "Act", "Check", "Tell"] as const;
const STEP_MS = 650;

export function CycleStrip({ messages, events }: { messages: ChatMessage[]; events: AutopilotEvent[] }) {
  const cycles = buildCycles(messages, events);
  const latest = cycles[cycles.length - 1];
  const [shownId, setShownId] = useState<string | null>(null);
  const [step, setStep] = useState<number>(STEPS.length); // how many steps are lit
  const queue = useRef<string[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  function playNext() {
    const id = queue.current.shift();
    if (!id) {
      timer.current = null;
      return;
    }
    // Steps advance for everyone (it shows the order the agent works in); with reduced
    // motion the CSS simply drops the fade between states.
    setShownId(id);
    setStep(0);
    let s = 0;
    const tick = () => {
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
        How HlelaPlan thinks <small>{c ? `${c.kind === "autopilot" ? "Autopilot" : "Reply to Thandi"} · ${c.time}` : "live"}</small>
      </h3>
      {!c ? (
        <div className="empty">Each time HlelaPlan acts, you&apos;ll see its loop here: what it noticed, what it decided, which tools it used, what the database said, and what it told Thandi.</div>
      ) : (
        <>
          <ol className="cycle">
            {STEPS.map((name, i) => {
              const state = i < step ? "done" : i === step ? "now" : "todo";
              const body =
                name === "Notice" ? c.notice :
                name === "Decide" ? c.decide :
                name === "Check" ? c.check.text :
                name === "Tell" ? c.tell : "";
              return (
                <li key={name} className={`step ${state}${name === "Check" && !c.check.ok && state === "done" ? " refused" : ""}`}>
                  <span className="n">{i + 1}</span>
                  <b>{name}</b>
                  {name === "Act" ? (
                    <span className="tools">{c.act.length ? c.act.map((t, k) => <span key={k} className="tool">{t}</span>) : <span className="muted">No tools needed</span>}</span>
                  ) : (
                    <span className="txt">{body}</span>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="cycle-foot">
            {step < STEPS.length ? "Working…" : c.waiting ? "Waiting for Thandi's OK before anything is sent." : "Done. Back to watching the shop."}
          </p>
        </>
      )}
    </div>
  );
}
