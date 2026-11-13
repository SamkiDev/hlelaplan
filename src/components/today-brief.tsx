"use client";

import { VoiceRecorder } from "./voice-recorder";
import { ReminderReview } from "./reminder-review";

/* eslint-disable @typescript-eslint/no-explicit-any */

export function TodayBrief({ data, onOpen, onChanged, notify }: { data: any; onOpen: (view: string) => void; onChanged: () => void; notify?: (text: string) => void }) {
  const { shop, summary: s, creditBook: book, power, clock, settings } = data;
  const low: any[] = s.lowStock ?? [];
  const overdue: any[] = book.rows.filter((row: any) => row.overdue);
  const events: any[] = data.autopilot ?? [];
  const latestEvent = events[0];
  const hour = Number(clock.time.split(":")[0]);
  const greeting = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const plans = [
    { time: "07:00", title: "Morning briefing", enabled: settings.morningBriefing, triggers: ["morning_briefing"] },
    { time: "From 07:00", title: "Review overdue credit", enabled: settings.overdueReminders, triggers: ["overdue_credit"] },
    ...(power.start ? [{ time: "2h before power cut", title: "Power checklist · simulated", enabled: settings.powerWarnings, triggers: ["power_warning"] }] : []),
    { time: "19:00", title: "Closing cash-up", enabled: settings.closingCashup, triggers: ["closing_cashup", "closing_nudge"] },
  ];

  return (
    <div className="workspace-today">
      <header className="workspace-heading">
        <div><h2>Good {greeting}, {shop.ownerName}.</h2><p>{shop.name} · {data.today} · {clock.time}</p></div>
        <span className="workspace-mode">Fictional shop</span>
      </header>
      <dl className="daily-totals" aria-label="Today's shop totals">
        <div><dt>Sales recorded</dt><dd>{s.totalSales}</dd><span>{s.cashSales} cash · {s.creditSales} credit</span></div>
        <div><dt>Cash received</dt><dd>{s.cashInTill}</dd><span>Cash sales + repayments</span></div>
        <div><dt>Owed to you</dt><dd>{book.total}</dd><span>{book.rows.length} customers · {book.overdueCount} overdue</span></div>
        <div><dt>Low stock</dt><dd>{low.length}<small> {low.length === 1 ? "product" : "products"}</small></dd><span>At or below your minimum</span></div>
      </dl>
      <div className="work-columns">
        <div className="work-primary">
          <VoiceRecorder onChanged={onChanged} compact />
          <section className="attention" aria-labelledby="attention-title">
            <div className="section-heading"><h3 id="attention-title">Needs your attention</h3><span>{low.length + overdue.length} items</span></div>
            <ul className="attention-list">
              {low.map((product: any) => <li key={product.product}><div><strong>{product.product} is running low</strong><p>{product.stock} left · minimum {product.minStock}</p></div><button className="btn" type="button" onClick={() => onOpen("dash-wholesaler")}>View restock list</button></li>)}
              {overdue.map((row: any) => <li key={row.name}><div><strong>{row.name} owes {row.balance}</strong><p>Overdue · on the book since {row.since}</p></div><button className="btn" type="button" onClick={() => onOpen("dash-credit")}>View credit</button></li>)}
              {!low.length && !overdue.length && <li><div><strong>No low stock or overdue balances.</strong><p>Based on the shop’s current records.</p></div></li>}
            </ul>
            {power.start && <div className="power-notice"><span className="st warn">Simulated</span><p>Power plan: {power.start}–{power.end}</p><button className="text-button" type="button" onClick={() => onOpen("dash-power")}>View power details</button></div>}
          </section>
        </div>
        <aside className="work-secondary" aria-label="Reminder and quick actions">
          <ReminderReview data={data} onChanged={onChanged} notify={notify} />
          {!data.reminder && <section className="reminder-empty"><h3>You decide what goes out.</h3><p>No reminder is ready to review. You can prepare a draft from the credit book.</p><button className="btn" type="button" onClick={() => onOpen("dash-credit")}>Open credit book</button><small>Customer delivery is unavailable.</small></section>}
          <div className="record-shortcuts"><h3>Record with a form</h3><button type="button" className="text-button" onClick={() => onOpen("dash-stock")}>Cash sale or stock update</button><button type="button" className="text-button" onClick={() => onOpen("dash-credit")}>Credit sale or repayment</button></div>
        </aside>
      </div>
      <details className="workspace-details">
        <summary>Today’s checks <span>{latestEvent ? `Latest recorded activity · ${latestEvent.time}` : "No checks recorded yet"}</span></summary>
        <p>Configured checks run when triggered. A planned time alone does not mean a check ran.</p>
        <ol className="check-timeline">
          {plans.map((plan) => {
            const event = events.find((item: any) => plan.triggers.includes(item.trigger));
            return <li key={plan.title}><time>{plan.time}</time><strong>{plan.title}</strong><span className={`st ${event ? "ok" : "neutral"}`}>{event ? `Recorded ${event.time}` : plan.enabled ? "Planned" : "Paused"}</span></li>;
          })}
        </ol>
        {latestEvent && <p className="last-check">{latestEvent.reasoning}</p>}
        <button className="text-button" type="button" onClick={() => onOpen("dash-loop")}>Inspect agent steps</button>
      </details>
      <details className="workspace-details accounting-details"><summary>How today’s figures are calculated</summary><p>Sales include cash and credit sales. Cash received includes cash sales and repayments, with no opening float. Customer balances include earlier unpaid credit.</p><p>Gross profit: <strong>{s.grossProfit}</strong>, using recorded stock costs and excluding running costs. It is separate from cash received.</p></details>
    </div>
  );
}
