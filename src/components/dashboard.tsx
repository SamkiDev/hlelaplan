"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/shop/types";
import { AuthorityPanel } from "./authority";
import { CycleStrip } from "./cycle-strip";
import { RichText } from "./rich-text";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Data = any;

const TRIGGER_LABELS: Record<string, string> = {
  morning_briefing: "Morning briefing",
  overdue_credit: "Overdue credit",
  power_warning: "Power warning",
  closing_cashup: "Closing cash-up",
  closing_nudge: "Closing reminder",
};

const CLOCK_STOPS = [
  { time: "07:00", label: "Morning" },
  { time: "12:00", label: "Midday" },
  { time: "16:00", label: "Afternoon" },
  { time: "19:00", label: "Closing" },
];

/** Remembers which rows changed since the last refresh so they can flash. */
function useChanged(items: { key: string; value: string }[]) {
  const prev = useRef<Map<string, string> | null>(null);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const sig = JSON.stringify(items);
  useEffect(() => {
    const now = new Map(items.map((i) => [i.key, i.value]));
    if (prev.current) {
      const diff = new Set<string>();
      now.forEach((v, k) => prev.current!.get(k) !== v && diff.add(k));
      if (diff.size) setChanged(diff);
    }
    prev.current = now;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  return changed;
}

export function DashboardApp() {
  const [data, setData] = useState<Data | null>(null);
  const [budget, setBudget] = useState(600);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/state${budget > 0 ? `?budget=${budget}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData(await res.json());
      setError(null);
    } catch {
      setError("Can't reach the shop data right now. Retrying…");
    }
  }, [budget]);

  // Poll so WhatsApp messages and autopilot actions show up live.
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [refresh]);

  async function moveClock(time: string | null) {
    setMoving(time ?? "live");
    const res = await fetch("/api/demo/clock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ time }) }).catch(() => null);
    const json = res?.ok ? await res.json() : null;
    const n = json?.messages?.length ?? 0;
    setLastRun(
      !json
        ? "Couldn't move the clock."
        : json.queued
          ? "Started an autopilot cycle in the workflow engine. HlelaPlan's messages appear here and on the phone as it runs."
          : n
            ? `HlelaPlan checked the shop and sent ${n} message${n === 1 ? "" : "s"} on WhatsApp by itself.`
            : "HlelaPlan checked the shop. Nothing needs attention right now.",
    );
    setMoving(null);
    refresh();
  }

  async function reset() {
    setMoving("reset"); // locks the clock buttons so a jump can't land mid-reset
    await fetch("/api/reset", { method: "POST" }).catch(() => null);
    setLastRun("Demo reset. Clock set to 06:30. Move it to 07:00 to start the day.");
    setMoving(null);
    refresh();
  }

  const label = data
    ? `${data.store === "supabase" ? "Supabase" : "Demo data in memory"} · ${data.agent === "grok" ? "Grok agent" : "mock agent"} · ${data.workflows?.enabled ? "workflow engine on" : "no workflow engine"}`
    : "Loading…";

  return (
    <div className="wrap">
      <header className="top">
        <div className="brand">
          <div className="mark" aria-hidden="true">H</div>
          <div>
            <h1>Hlela<span>Plan</span></h1>
            <p>Your business, in order.</p>
          </div>
        </div>
        <div className="top-right">
          <span className="pill"><span className="dot" />{label}</span>
          <Link className="btn" href="/whatsapp" target="_blank">WhatsApp view ↗</Link>
          {data?.workflows?.dashboardUrl && (
            <a className="btn" href={data.workflows.dashboardUrl} target="_blank" rel="noreferrer">Workflow engine ↗</a>
          )}
          <button className="btn" type="button" onClick={reset} disabled={moving !== null}>{moving === "reset" ? "Resetting…" : "Reset demo"}</button>
        </div>
      </header>
      <div className="beads" aria-hidden="true" />
      {error && <div className="banner" role="status" style={{ marginBottom: 16 }}>{error}</div>}

      {data && (
        <div className="clockbar" style={{ marginBottom: 18 }}>
          <span className="lbl">Shop time</span>
          <span className="now">{data.clock.time}</span>
          <span className="st warn">{data.clock.demo ? "Demo clock" : "Live time"}</span>
          <span className="spacer" />
          <span className="lbl">Jump to</span>
          {CLOCK_STOPS.map((s) => (
            <button key={s.time} type="button" className={`btn${data.clock.demo && data.clock.time === s.time ? " on" : ""}`} onClick={() => moveClock(s.time)} disabled={moving !== null}>
              {s.time} {s.label}
            </button>
          ))}
          <button type="button" className={`btn${!data.clock.demo ? " on" : ""}`} onClick={() => moveClock(null)} disabled={moving !== null}>Live</button>
          <span className="note" role="status">{moving === "reset" ? "Resetting the demo shop…" : moving ? "HlelaPlan is checking the shop…" : lastRun ?? "Each jump lets HlelaPlan check the shop by itself and message Thandi if something needs attention."}</span>
        </div>
      )}

      <Dashboard data={data} budget={budget} setBudget={setBudget} onChanged={refresh} />
    </div>
  );
}

function Dashboard({ data, budget, setBudget, onChanged }: { data: Data | null; budget: number; setBudget: (n: number) => void; onChanged: () => void }) {
  const products: any[] = data?.products ?? [];
  const book: any[] = data?.creditBook.rows ?? [];
  const changedStock = useChanged(products.map((p) => ({ key: p.id, value: String(p.stock) })));
  const changedBook = useChanged(book.map((r) => ({ key: r.name, value: r.balance })));
  const changedEvents = useChanged((data?.autopilot ?? []).map((e: any) => ({ key: e.id, value: e.id })));

  if (!data) return <section className="dash"><div className="empty">Loading the shop…</div></section>;

  const s = data.summary;
  const restock = data.restock;
  const power = data.power;
  const low = products.filter((p) => p.low);
  const totalStock = products.reduce((a, p) => a + p.stock, 0);
  const recent: ChatMessage[] = data.latestMessages ?? [];
  const latest = recent.slice(-6);

  return (
    <section className="dash" aria-label="Shop dashboard">
      <div className="dash-head">
        <h2>{data.shop.name}</h2>
        <span>{data.shop.location} · {data.today} · updates live</span>
      </div>

      <div className="kpis">
        <div className="kpi"><span className="k">Sales today</span><span className="v">{s.totalSales}</span><span className="s">{s.cashSales} cash · {s.creditSales} credit</span></div>
        <div className="kpi"><span className="k">Gross profit</span><span className="v">{s.grossProfit}</span><span className="s">before running costs</span></div>
        <div className={`kpi${data.creditBook.overdueCount ? " attn" : ""}`}><span className="k">Owed to you</span><span className="v">{data.creditBook.total}</span><span className="s">{book.length} people · {data.creditBook.overdueCount} overdue</span></div>
        <div className={`kpi${low.length ? " attn" : ""}`}><span className="k">Low stock</span><span className="v">{low.length}</span><span className="s">{low.length ? low.map((p) => p.name.split(" ")[0]).join(", ") : "all good"}</span></div>
      </div>

      <div className="panels">
        <CycleStrip messages={recent} events={data.autopilot} />

        <div className="panel">
          <h3>Autopilot <small>what HlelaPlan did on its own today</small></h3>
          <div className="events">
            {data.autopilot.length ? data.autopilot.map((e: any) => (
              <div key={e.id} className={`event${changedEvents.has(e.id) ? " flash" : ""}`}>
                <time>{e.time}</time>
                <b>{TRIGGER_LABELS[e.trigger] ?? e.trigger}</b>
                <p className="why">{e.reasoning}</p>
                <div className="acts">{e.actions.map((a: string, i: number) => <span key={i} className="tool">{a} ✓</span>)}</div>
              </div>
            )) : <div className="empty">Nothing yet. Jump the clock to 07:00 and HlelaPlan will check the shop and message Thandi by itself.</div>}
          </div>
        </div>

        <AuthorityPanel
          settings={data.settings}
          onItsOwn={data.autonomy?.onItsOwn ?? 0}
          ownerMessages={data.autonomy?.ownerMessages ?? 0}
          waitingForOk={data.waitingForOk ?? 0}
          onSaved={onChanged}
        />

        <div className="panel">
          <h3>Latest on WhatsApp <small><Link href="/whatsapp" target="_blank">open ↗</Link></small></h3>
          <div className="mini">
            {latest.length ? latest.map((m) => (
              <div key={m.id} className={`m ${m.from}`}>
                <span className="who">{m.from === "owner" ? data.shop.ownerName : m.proactive ? "HlelaPlan · autopilot" : "HlelaPlan"}</span>
                <RichText text={m.text.length > 260 ? m.text.slice(0, 260) + "…" : m.text} />
              </div>
            )) : <div className="empty">No messages yet.</div>}
          </div>
        </div>

        <div className="panel">
          <h3>Stock <small>{totalStock} items on the shelf</small></h3>
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>Product</th><th className="num">Left</th><th className="num">Min</th><th className="num">Sell / cost</th><th></th></tr></thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className={changedStock.has(p.id) ? "flash" : ""}>
                    <td>{p.name}<div className="bar"><i className={p.low ? "low" : ""} style={{ width: `${Math.min(100, Math.round((p.stock / Math.max(1, p.minStock * 3)) * 100))}%` }} /></div></td>
                    <td className="num"><b>{p.stock}</b></td>
                    <td className="num">{p.minStock}</td>
                    <td className="num">{p.sell} / {p.cost}</td>
                    <td className="num"><span className={`st ${p.low ? "bad" : "ok"}`}>{p.low ? "Low" : "OK"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <h3>Credit book <small>who owes what</small></h3>
          <div className="ledger">
            <div className="lh"><span>Name</span><span>Since</span><span style={{ textAlign: "right" }}>Owes</span><span></span></div>
            {book.length ? book.map((r) => (
              <div key={r.name} className={`row${changedBook.has(r.name) ? " flash" : ""}`}>
                <span className="who">{r.name}</span>
                <span className="since">since {r.since}</span>
                <span className="amt">{r.balance}</span>
                <span className={`st ${r.overdue ? "bad" : "ok"}`}>{r.overdue ? "Overdue" : "OK"}</span>
              </div>
            )) : <div className="row"><span className="since">Nobody owes you anything.</span></div>}
            <div className="total"><span>Total owed</span><b>{data.creditBook.total}</b></div>
          </div>
          {data.reminder && (
            <div className="reminder">
              <div className="rh">
                <span>Reminder to {data.reminder.customer}</span>
                <span className={`st ${data.reminder.status === "approved" ? "ok" : "warn"}`}>{data.reminder.status === "approved" ? `Approved by ${data.shop.ownerName}` : "Waiting for your OK"}</span>
              </div>
              {data.reminder.text}
            </div>
          )}
        </div>

        <div className="panel">
          <h3>Wholesaler list <small>suggested for the next 2 days</small></h3>
          <label className="budget" htmlFor="budget">
            Budget R
            <input id="budget" type="number" min={0} step={50} value={budget || ""} placeholder="none" onChange={(e) => setBudget(Number(e.target.value))} />
          </label>
          {restock.items.filter((i: any) => i.qty > 0).length ? (
            <div className="tbl-wrap">
              <table className="slip">
                <thead><tr><th>Qty</th><th>Item</th><th className="num">@</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {restock.items.filter((i: any) => i.qty > 0).map((i: any) => (
                    <tr key={i.product}><td>{i.qty}</td><td>{i.product}{i.cutToFitBudget ? " *" : ""}</td><td className="num">{i.unitCost}</td><td className="num">{i.cost}</td></tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={3}>Total</td><td className="num">{restock.total}</td></tr>
                  {restock.leftOver && <tr><td colSpan={3}>Left from budget</td><td className="num">{restock.leftOver}</td></tr>}
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="empty">Stock looks fine for the next two days.</div>
          )}
        </div>

        <div className="panel">
          <h3>Power <small>simulated schedule</small></h3>
          <div className="power">
            <div>
              <div className="when">{power.start}–{power.end}</div>
              <div style={{ color: "var(--muted)", fontSize: "13.5px" }}>Today · {String(power.kind).toLowerCase()} · {String(power.area).toLowerCase()}</div>
            </div>
            <span className={`st ${power.alertSentToday ? "ok" : "warn"}`}>{power.alertSentToday ? "Alert sent" : "Autopilot warns 2 hours before"}</span>
          </div>
          <h3 style={{ marginTop: 6 }}>Activity <small>every change is logged</small></h3>
          <div className="auditlog">
            {data.audit.length ? data.audit.map((a: any, i: number) => (
              <div key={i}>{a.time} <b>{a.tool}</b> {a.note}</div>
            )) : <div>No changes yet.</div>}
          </div>
        </div>
      </div>
    </section>
  );
}
