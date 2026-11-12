"use client";

import Link from "next/link";
import { VoiceRecorder } from "./voice-recorder";

/* eslint-disable @typescript-eslint/no-explicit-any */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "29 Oct" → a date in the current year (or last year if it would be in the future). */
function parseDay(label: string, today: Date): Date | null {
  const m = /^(\d{1,2})\s+([A-Za-z]{3})/.exec(label ?? "");
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].slice(0, 1).toUpperCase() + m[2].slice(1, 3).toLowerCase());
  if (month < 0) return null;
  const d = new Date(today.getFullYear(), month, Number(m[1]));
  if (d.getTime() > today.getTime() + 86400000) d.setFullYear(d.getFullYear() - 1);
  return d;
}

function daysBetween(from: string, to: string): number | null {
  const today = parseDay(to, new Date());
  const start = parseDay(from, today ?? new Date());
  if (!today || !start) return null;
  const days = Math.round((today.getTime() - start.getTime()) / 86400000);
  return days >= 0 ? days : null;
}

function hhmm(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function toMinutes(time: string | undefined, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

interface Item {
  tag: string;
  tone: "bad" | "warn" | "info" | "ok";
  text: string;
  action?: { label: string; view: string };
  href?: string;
}

export function TodayBrief({ data, onOpen, onChanged }: { data: any; onOpen: (view: string) => void; onChanged?: () => void }) {
  const shop = data.shop;
  const s = data.summary;
  const book = data.creditBook;
  const power = data.power;
  const restock = data.restock;
  const clock = data.clock;
  const events: any[] = data.autopilot ?? [];
  const reminder = data.reminder;
  const settings = data.settings;

  const now = toMinutes(clock.time, 8 * 60);
  const part = now < 12 * 60 ? "morning" : now < 17 * 60 ? "afternoon" : "evening";
  const low = (s.lowStock ?? []) as { product: string; stock: number; minStock: number }[];
  const overdue = (book.rows ?? []).filter((r: any) => r.overdue);
  const planned = (restock.items ?? []).filter((i: any) => i.qty > 0);
  const items: Item[] = [];

  if (low.length) {
    const names = low.map((p) => `${p.product} (${p.stock} left, you keep ${p.minStock})`).join(", ");
    const covered = planned.length
      ? ` I've put ${planned.map((i: any) => `${i.qty} × ${i.product}`).join(", ")} on the wholesaler list — ${restock.total} of your ${restock.budget}.`
      : "";
    items.push({
      tag: "Stock",
      tone: "bad",
      text: `Running low on ${names}.${covered}`,
      action: { label: "Wholesaler list", view: "dash-wholesaler" },
    });
  }

  if (overdue.length) {
    const names = overdue
      .map((r: any) => {
        const days = daysBetween(r.since, data.summary.date);
        return `${r.name} ${r.balance}${days !== null ? ` (${days} days)` : ""}`;
      })
      .join(", ");
    const followUp = reminder
      ? reminder.status === "approved"
        ? ` I sent ${reminder.customer} the reminder you approved.`
        : ` I've drafted a reminder to ${reminder.customer} — I won't send it until you say OK.`
      : "";
    items.push({
      tag: "Credit",
      tone: "bad",
      text: `${overdue.length === 1 ? "One person is" : `${overdue.length} people are`} overdue: ${names}. ${book.total} is owed to you in total.${followUp}`,
      action: { label: "Credit book", view: "dash-credit" },
    });
  }

  if (reminder && !overdue.length) {
    items.push({
      tag: "Reminder",
      tone: "warn",
      text:
        reminder.status === "approved"
          ? `I sent ${reminder.customer} the reminder you approved.`
          : `I've drafted a reminder to ${reminder.customer}. I won't send it until you say OK.`,
      action: { label: "Review it", view: "dash-credit" },
    });
  }

  if (power.start) {
    const warnAt = toMinutes(power.start, now) - 120;
    items.push({
      tag: "Power",
      tone: "info",
      text: power.alertSentToday
        ? `${power.kind} today ${power.start}–${power.end}. I sent you the checklist.`
        : `${power.kind} today ${power.start}–${power.end}. I'll warn you at ${hhmm(warnAt)} with the fridge, card machine and lights checklist.`,
      action: { label: "Power plan", view: "dash-power" },
    });
  }

  if (s.totalSalesCents > 0) {
    items.push({
      tag: "Sales",
      tone: "ok",
      text: `You've taken ${s.totalSales} today — ${s.cashSales} cash, ${s.creditSales} credit. Gross profit is ${s.grossProfit} so far.`,
    });
  } else if (now >= 12 * 60) {
    items.push({
      tag: "Sales",
      tone: now >= 19 * 60 ? "warn" : "info",
      text:
        now >= 19 * 60
          ? "No sales recorded today, so I can't do the cash-up yet. Tell me what you sold and I'll work it out from what's left on the shelf."
          : "No sales recorded yet today. Tell me what you sold on WhatsApp and I'll update stock, the credit book and today's totals.",
      action: { label: "Log a sale", view: "dash-stock" },
      href: "/whatsapp",
    });
  }

  const needsYou = items.filter((i) => i.tone === "bad" || i.tone === "warn").length;
  const lead =
    needsYou === 0
      ? "I checked the shop — everything is in order. I'll keep watching and step in if something changes."
      : `${needsYou === 1 ? "One thing needs" : `${needsYou} things need`} you ${part === "morning" ? "before you open" : "right now"}. The rest I can handle.`;

  const warnMin = power.start ? Math.max(0, toMinutes(power.start, now) - 120) : 0;
  const plan = [
    { time: 7 * 60, title: "Morning briefing", text: "low stock, who owes you, today's plan" },
    { time: 12 * 60, title: "Midday check", text: "sales so far, stock and the credit book" },
    ...(power.start ? [{ time: warnMin, title: "Power warning", text: `${power.start}–${power.end} · ${String(power.kind).toLowerCase()}` }] : []),
    { time: 19 * 60, title: "Closing cash-up", text: "ask for your sales, then send the cash-up" },
  ].sort((a, b) => a.time - b.time);
  const nextIdx = plan.findIndex((p) => p.time > now);
  const latestEvent = events.length ? events[events.length - 1] : null;

  return (
    <div className="today">
      <VoiceRecorder onChanged={onChanged} />

      <section className="brief" aria-label="HlelaPlan's briefing for today">
        <header className="brief-top">
          <div className="brief-avatar" aria-hidden="true">H</div>
          <div className="brief-id">
            <b>HlelaPlan</b>
            <span>{shop.name} · {shop.location}</span>
          </div>
          <span className={`st ${settings.morningBriefing ? "ok" : "warn"}`}>{settings.morningBriefing ? "On autopilot" : "Autopilot paused"}</span>
        </header>

        <h2 className="brief-hello">Good {part}, {shop.ownerName}.</h2>
        <p className="brief-lead">{lead} <span className="brief-checked">I checked the shop at {clock.time}.</span></p>

        <div className="brief-quick" aria-label="Quick updates">
          <span>Quick update</span>
          <button type="button" className="btn" onClick={() => onOpen("dash-stock")}>Log a sale</button>
          <button type="button" className="btn" onClick={() => onOpen("dash-credit")}>Put something on the book</button>
          <button type="button" className="btn" onClick={() => onOpen("dash-credit")}>Record a payment</button>
        </div>

        <ul className="brief-items">
          {items.map((item) => (
            <li key={item.tag} className={`brief-item ${item.tone}`}>
              <span className="tag">{item.tag}</span>
              <p>{item.text}</p>
              {(item.action || item.href) && (
                <span className="brief-acts">
                  {item.action && (
                    <button type="button" className="btn" onClick={() => onOpen(item.action!.view)}>{item.action.label} →</button>
                  )}
                  {item.href && <Link className="btn" href={item.href} target="_blank">Open WhatsApp ↗</Link>}
                </span>
              )}
            </li>
          ))}
        </ul>

        <footer className="brief-foot">
          <span>
            {settings.autoApproveReminders
              ? "Reminders go out without asking — switch that off in Authority if you'd rather approve each one."
              : "I never message a customer without your OK."}
          </span>
          <div className="brief-links">
            <button type="button" className="btn" onClick={() => onOpen("dash-loop")}>See how I think →</button>
            <Link className="btn primary" href="/whatsapp" target="_blank">Ask me on WhatsApp ↗</Link>
          </div>
        </footer>
      </section>

      <aside className="panel plan" aria-label="Today's plan">
        <h3>My plan for today <small>what I do without being asked</small></h3>
        <ol className="plan-list">
          {plan.map((p, i) => (
            <li key={`${p.time}-${p.title}`} className={p.time <= now ? "done" : i === nextIdx ? "next" : ""}>
              <time>{hhmm(p.time)}</time>
              <span className="plan-dot" aria-hidden="true" />
              <div>
                <b>{p.title}</b>
                <span>{p.text}</span>
              </div>
            </li>
          ))}
        </ol>
        <div className="plan-last">
          {latestEvent ? (
            <>
              <span className="lbl">Last done on my own</span>
              <b>{latestEvent.time} · {latestEvent.reasoning}</b>
              <div className="acts">
                {latestEvent.actions.map((a: string, i: number) => <span key={i} className="tool">{a} ✓</span>)}
              </div>
            </>
          ) : (
            <>
              <span className="lbl">Last done on my own</span>
              <b>Nothing yet today. Jump the clock to 07:00 and watch me start the day.</b>
            </>
          )}
        </div>
      </aside>

      <div className="kpis">
        <div className="kpi"><span className="k">Sales today</span><span className="v">{s.totalSales}</span><span className="s">{s.cashSales} cash · {s.creditSales} credit</span></div>
        <div className="kpi"><span className="k">Gross profit</span><span className="v">{s.grossProfit}</span><span className="s">before running costs</span></div>
        <div className={`kpi${book.overdueCount ? " attn" : ""}`}><span className="k">Owed to you</span><span className="v">{book.total}</span><span className="s">{book.rows.length} people · {book.overdueCount} overdue</span></div>
        <div className={`kpi${low.length ? " attn" : ""}`}><span className="k">Low stock</span><span className="v">{low.length}</span><span className="s">{low.length ? low.map((p) => p.product).join(", ") : "all good"}</span></div>
      </div>
    </div>
  );
}
