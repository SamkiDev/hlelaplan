"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/shop/types";
import { AuthorityPanel } from "./authority";
import { CycleStrip } from "./cycle-strip";
import { RichText } from "./rich-text";
import { CreditActions, PaymentButton, ReceiveDeliveryButton, StockActions } from "./shop-actions";
import { TodayBrief } from "./today-brief";
import { ReminderReview } from "./reminder-review";
import { BrandMark } from "./brand-mark";
import { NavigationIcon, type NavigationIconName } from "./icons";
import { WorkflowsPage } from "./workflows-page";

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

/** Pages in the dashboard menu, in order. Each one is shown on its own; only the active page is rendered. */
const DASH_SECTIONS = [
  "dash-today",
  "dash-loop",
  "dash-autopilot",
  "dash-workflows",
  "dash-authority",
  "dash-whatsapp",
  "dash-stock",
  "dash-credit",
  "dash-wholesaler",
  "dash-power",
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
  const [toast, setToast] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const refreshSequence = useRef(0);

  // Writes made on the dashboard get a short confirmation, even when the row they touched disappears.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const res = await fetch(`/api/state${budget > 0 ? `?budget=${budget}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const nextData = await res.json();
      if (sequence !== refreshSequence.current) return;
      setData(nextData);
      setLastRefreshed(new Date());
      setError(null);
    } catch {
      if (sequence === refreshSequence.current) setError("Shop records could not be refreshed. Any figures below are the last loaded records.");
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
            ? `HlelaPlan checked the shop and added ${n} message${n === 1 ? "" : "s"} to the shop chat.`
            : "HlelaPlan checked the shop. Nothing needs attention right now.",
    );
    setMoving(null);
    refresh();
  }

  async function reset() {
    setMoving("reset"); // locks the clock buttons so a jump can't land mid-reset
    const result = await fetch("/api/reset", { method: "POST" }).catch(() => null);
    setLastRun(result?.ok ? "Demo reset. Clock set to 06:30. Move it to 07:00 to start the day." : "Could not reset the demo. Check the connection and try again.");
    setMoving(null);
    refresh();
  }

  const label = data
    ? `${data.store === "supabase" ? "Supabase" : "Demo data in memory"} · ${data.agent === "grok" ? "Grok agent" : "mock agent"} · ${data.workflows?.enabled ? "workflow engine on" : "no workflow engine"}`
    : "Loading…";

  return (
    <div className={`platform wrap${reduceMotion ? " reduced-motion" : ""}`}>
      <header className="top">
        <div className="brand">
          <BrandMark />
          <div>
            <h1>Hlela<span>Plan</span></h1>
            <p>Your shop, in order.</p>
          </div>
        </div>
        <div className="top-right">
          <span className="platform-environment">{data?.agent === "grok" ? "Grok adapter selected · connection unverified" : "Local demo · mock agent"}</span>
          <Link className="btn" href="/whatsapp">Open shop chat</Link>
          {data?.workflows?.dashboardUrl && (
            <a className="btn" href={data.workflows.dashboardUrl} target="_blank" rel="noreferrer">Workflow engine ↗</a>
          )}
        </div>
      </header>
      <div className={`refresh-state${error ? " stale" : ""}`}>
        {error && <p role="status">{error}</p>}
        {lastRefreshed && <span>Last refreshed {lastRefreshed.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" })}</span>}
        {error && <button className="btn" type="button" onClick={refresh}>Refresh records</button>}
      </div>
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          <button type="button" className="btn ghost" aria-label="Dismiss" onClick={() => setToast(null)}>×</button>
        </div>
      )}

      {data && (
        <details className="demo-controls">
          <summary>Demo controls <span>{data.clock.time} · fictional shop</span></summary>
          <p>{label}. Changes here affect this local rehearsal.</p>
          <label className="motion-setting"><input type="checkbox" checked={reduceMotion} onChange={e => setReduceMotion(e.target.checked)} /> Reduce interface motion</label>
          <div className="clockbar">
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
          <button className="btn" type="button" onClick={reset} disabled={moving !== null}>{moving === "reset" ? "Resetting…" : "Reset demo"}</button>
          <span className="note" role="status">{moving === "reset" ? "Resetting the demo shop…" : moving ? "HlelaPlan is checking the shop…" : lastRun ?? "Run a scheduled check against the fictional shop. Messages appear in the local chat."}</span>
          </div>
        </details>
      )}

      <Dashboard data={data} budget={budget} setBudget={setBudget} onChanged={refresh} notify={setToast} reduceMotion={reduceMotion} />
    </div>
  );
}

function Dashboard({ data, budget, setBudget, onChanged, notify, reduceMotion }: { reduceMotion: boolean; data: Data | null; budget: number; setBudget: (n: number) => void; onChanged: () => void; notify: (text: string) => void }) {
  const products: any[] = data?.products ?? [];
  const book: any[] = data?.creditBook.rows ?? [];
  const changedStock = useChanged(products.map((p) => ({ key: p.id, value: String(p.stock) })));
  const changedBook = useChanged(book.map((r) => ({ key: r.name, value: r.balance })));
  const changedEvents = useChanged((data?.autopilot ?? []).map((e: any) => ({ key: e.id, value: e.id })));
  const [view, setView] = useState(DASH_SECTIONS[0]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [budgetInput, setBudgetInput] = useState(String(budget));
  const [budgetError, setBudgetError] = useState("");
  const contentRef = useRef<HTMLElement>(null);

  // Keep the URL hash in step with the page, so a refresh or a shared link opens the same view.
  useEffect(() => {
    const sync = () => {
      const id = window.location.hash.slice(1);
      if (DASH_SECTIONS.includes(id)) setView(id);
    };
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);

  function openView(id: string) {
    setView(id);
    setMobileNavOpen(false);
    requestAnimationFrame(() => contentRef.current?.focus({ preventScroll: true }));
    if (window.location.hash.slice(1) !== id) window.history.pushState(null, "", `#${id}`);
    const reduce = reduceMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }

  if (!data) return <section className="dash" aria-busy="true"><div className="empty" role="status">Loading your shop records…</div></section>;

  const restock = data.restock;
  const power = data.power;
  const low = products.filter((p) => p.low);
  const totalStock = products.reduce((a, p) => a + p.stock, 0);
  const recent: ChatMessage[] = data.latestMessages ?? [];
  const latest = recent.slice(-6);
  const menu: { id: string; label: string; meta?: string; attn?: boolean; group?: string; icon: NavigationIconName }[] = [
    { id: "dash-today", icon: "today", label: "Today", group: "Your shop" },
    { id: "dash-stock", icon: "stock", label: "Stock & sales", meta: low.length ? `${low.length} low` : undefined, attn: low.length > 0 },
    { id: "dash-credit", icon: "credit", label: "Credit book", meta: data.waitingForOk ? `${data.waitingForOk} to review` : undefined, attn: data.waitingForOk > 0 },
    { id: "dash-wholesaler", icon: "list", label: "Wholesaler list" },
    { id: "dash-whatsapp", icon: "chat", label: "Shop chat" },
    { id: "dash-autopilot", icon: "activity", label: "Activity", group: "Assistant" },
    { id: "dash-workflows", icon: "steps", label: "Workflows", meta: data.workflows?.enabled ? "on" : "off", attn: !data.workflows?.enabled },
    { id: "dash-authority", icon: "permissions", label: "Permissions" },
    { id: "dash-power", icon: "power", label: "Power & records" },
    { id: "dash-loop", icon: "steps", label: "Agent steps" },
  ];

  return (
    <div className="dash-shell">
      <nav className={`dash-nav${mobileNavOpen ? " mobile-open" : ""}`} aria-label="Dashboard pages">
        <button className="mobile-section-toggle" type="button" aria-expanded={mobileNavOpen} aria-controls="dashboard-menu" onClick={() => setMobileNavOpen(!mobileNavOpen)}><span><NavigationIcon name="menu" />{menu.find(item => item.id === view)?.label}</span><span>{mobileNavOpen ? "Close menu" : "All sections"}</span></button>
        <div className="shop-identity"><strong>{data.shop.name}</strong><span>{data.shop.location}</span></div>
        <ul id="dashboard-menu">
          {menu.map((item) => (
            <li key={item.id}>
              {item.group && <p className="nav-group">{item.group}</p>}
              <button type="button" className={view === item.id ? "on" : ""} aria-current={view === item.id ? "page" : undefined} onClick={() => openView(item.id)}>
                <span className="nav-label"><NavigationIcon name={item.icon} />{item.label}</span>
                {item.meta && <em className={item.attn ? "attn" : ""}>{item.meta}</em>}
              </button>
            </li>
          ))}
        </ul>
        <p className="nav-foot">Fictional data<br />Customer delivery unavailable</p>
      </nav>

      <section className="dash" aria-label="Shop dashboard" ref={contentRef} tabIndex={-1}>
        {view !== "dash-today" && <header className="workspace-heading"><div><h2>{menu.find(item => item.id === view)?.label}</h2><p>{data.shop.name} · {data.today}</p></div><span className="workspace-mode">Fictional shop</span></header>}
        {view === "dash-today" && <TodayBrief data={data} onOpen={openView} onChanged={onChanged} notify={notify} />}

        {view === "dash-loop" && <CycleStrip messages={recent} events={data.autopilot} reduceMotion={reduceMotion} />}

        {view === "dash-autopilot" && (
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
              )) : <div className="empty">Nothing yet. Open Demo controls and run the 07:00 check to see the first recorded activity.</div>}
            </div>
          </div>
        )}

        {view === "dash-workflows" && <WorkflowsPage />}

        {view === "dash-authority" && (
          <AuthorityPanel
            settings={data.settings}
            onItsOwn={data.autonomy?.onItsOwn ?? 0}
            ownerMessages={data.autonomy?.ownerMessages ?? 0}
            waitingForOk={data.waitingForOk ?? 0}
            onSaved={onChanged}
          />
        )}

        {view === "dash-whatsapp" && (
          <div className="panel">
            <h3>Recent shop messages <small><Link href="/whatsapp">Open full chat</Link></small></h3>
            <div className="mini">
              {latest.length ? latest.map((m) => (
                <div key={m.id} className={`m ${m.from}`}>
                  <span className="who">{m.from === "owner" ? data.shop.ownerName : m.proactive ? "HlelaPlan · autopilot" : "HlelaPlan"}</span>
                  <RichText text={m.text.length > 260 ? m.text.slice(0, 260) + "…" : m.text} />
                </div>
              )) : <div className="empty">No messages yet.</div>}
            </div>
          </div>
        )}

        {view === "dash-stock" && (
          <>
            <StockActions data={data} onChanged={onChanged} />
            <div className="panel">
              <h3>Stock <small>{totalStock} items on the shelf</small></h3>
              <div className="tbl-wrap">
                <table className="stock-table">
                  <thead><tr><th>Product</th><th className="num">Left</th><th className="num">Min</th><th className="num">Sell / cost</th><th></th></tr></thead>
                  <tbody>
                    {products.map((p) => (
                      <tr key={p.id} className={changedStock.has(p.id) ? "flash" : ""}>
                        <td>{p.name}<div className="bar"><i className={p.low ? "low" : ""} style={{ width: `${Math.min(100, Math.round((p.stock / Math.max(1, p.minStock * 3)) * 100))}%` }} /></div></td>
                        <td className="num" data-label="Left"><b>{p.stock}</b></td>
                        <td className="num" data-label="Minimum">{p.minStock}</td>
                        <td className="num" data-label="Sell / cost">{p.sell} / {p.cost}</td>
                        <td className="num"><span className={`st ${p.low ? "bad" : "ok"}`}>{p.low ? "Low" : "OK"}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {view === "dash-credit" && (
          <div className="credit-workspace">
            <div className="panel">
              <h3>Credit book <small>customer balances</small></h3>
              <p className="record-explainer">Credit sales add to these balances. Repayments add to cash received, without counting as another sale. Amounts owed to suppliers are not tracked here.</p>
              <div className="ledger-wrap">
                <div className="ledger">
                  <div className="lh"><span>Name</span><span>Since</span><span style={{ textAlign: "right" }}>Owes</span><span></span><span>Paid</span></div>
                  {book.length ? book.map((r) => (
                    <div key={r.name} className={`row${changedBook.has(r.name) ? " flash" : ""}`}>
                      <span className="who">{r.name}</span>
                      <span className="since">since {r.since}</span>
                      <span className="amt">{r.balance}</span>
                      <span className={`st ${r.overdue ? "bad" : "ok"}`}>{r.overdue ? "Overdue" : "OK"}</span>
                      <span className="row-act"><PaymentButton name={r.name} balance={r.balance} onChanged={onChanged} notify={notify} /></span>
                    </div>
                  )) : <div className="row"><span className="since">Nobody owes you anything.</span></div>}
                  <div className="total"><span>Total owed</span><b>{data.creditBook.total}</b></div>
                </div>
              </div>

            </div>
            <ReminderReview data={data} onChanged={onChanged} notify={notify} />
            <CreditActions data={data} onChanged={onChanged} reminderCustomer={data.reminder?.customer} />
          </div>
        )}

        {view === "dash-wholesaler" && (
          <div className="panel">
            <h3>Wholesaler list <small>suggested for the next 2 days</small></h3>
            <form className="budget-form" onSubmit={event => {
              event.preventDefault();
              const value = budgetInput.trim();
              if (value && (!Number.isFinite(Number(value)) || Number(value) <= 0)) {
                setBudgetError("Enter an amount above R0, or leave blank for no spending limit.");
                return;
              }
              setBudgetError("");
              setBudget(value ? Number(value) : 0);
            }} noValidate>
              <label className="budget" htmlFor="budget">Spending limit (R)
                <input id="budget" type="number" min="0.01" step="0.01" value={budgetInput} placeholder="No spending limit" aria-describedby="budget-help budget-error" aria-invalid={!!budgetError} onChange={e => setBudgetInput(e.target.value)} />
              </label>
              <button className="btn" type="submit">Update list</button>
              <p id="budget-help">{budget ? `List uses a R${budget} limit.` : "No spending limit applied."} These are suggested purchases; nothing has been ordered.</p>
              {budgetError && <p id="budget-error" className="field-error" role="alert">{budgetError}</p>}
            </form>
            {restock.items.some((item: any) => item.cutToFitBudget) && <p className="record-explainer">* Quantity reduced to fit your spending limit. Some stock needs may remain.</p>}
            {restock.items.filter((i: any) => i.qty > 0).length ? (
              <>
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
                <ReceiveDeliveryButton
                  items={restock.items.filter((i: any) => i.qty > 0).map((i: any) => ({ product: i.product, qty: i.qty }))}
                  onChanged={onChanged}
                  notify={notify}
                />
              </>
            ) : (
              <div className="empty">{restock.items.some((item: any) => item.cutToFitBudget) ? "The spending limit is too low for the suggested items. Increase it to see what you can buy." : "No restock is suggested for the next two days, based on current records."}</div>
            )}
          </div>
        )}

        {view === "dash-power" && (
          <div className="panel">
            <h3>Power <small>simulated schedule</small></h3>
            <div className="power">
              <div>
                <div className="when">{power.start}–{power.end}</div>
                <div style={{ color: "var(--muted)", fontSize: "13.5px" }}>Today · {String(power.kind).toLowerCase()} · {String(power.area).toLowerCase()}</div>
              </div>
              <span className={`st ${power.alertSentToday ? "ok" : "warn"}`}>{power.alertSentToday ? "Checklist recorded in shop chat" : "Check planned 2 hours before"}</span>
            </div>
            <h3 style={{ marginTop: 6 }}>Activity <small>every change is logged</small></h3>
            <div className="auditlog">
              {data.audit.length ? data.audit.map((a: any, i: number) => (
                <div key={i}>{a.time} <b>{a.tool}</b> {a.note}</div>
              )) : <div>No changes yet.</div>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
