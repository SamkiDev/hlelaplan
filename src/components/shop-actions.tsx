"use client";

import { useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */

type Note = { tone: "ok" | "bad"; text: string };

/** Turns a tool result into a sentence a shop owner would say. */
const DONE: Record<string, (d: any) => string> = {
  record_sales: (d) => `Sale recorded: ${d.recorded} — ${d.total}. Stock and today's totals are updated.`,
  record_stock_count: (d) =>
    d.sold === "nothing" ? "The count matches the records — nothing sold since the last one." : `Count saved. I worked out that ${d.sold} sold and updated stock.`,
  receive_stock: (d) => `Delivery in: ${d.received}. Those units are back on the shelf.`,
  record_credit: (d) =>
    `${d.items} → ${d.customer}${d.newCustomer ? " (new name in the book)" : ""}. ${d.amount} added; ${d.customer} now owes ${d.balance}.`,
  record_credit_payment: (d) => `${d.customer} paid ${d.paid}. ${d.customer} now owes ${d.balance}.`,
  draft_credit_reminder: (d) => `Draft reminder for ${d.customer} is ready. It waits for your OK before anything is sent.`,
  approve_credit_reminder: (d) => `Reminder to ${d.customer} is approved. ${d.delivery ?? ""}`.trim(),
};

function useToolAction(onChanged: () => void, notify?: (text: string) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [last, setLast] = useState<{ name: string; text: string; data: any } | null>(null);

  async function run(label: string, name: string, input: unknown): Promise<string | null> {
    setBusy(label);
    setNote(null);
    const fail = (text: string) => {
      setNote({ tone: "bad", text });
      notify?.(text); // a row can disappear or the panel can scroll away, so failures also surface above the page
      return null;
    };
    try {
      const res = await fetch(`/api/tools/${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const json = await res.json().catch(() => null);
      if (!json) return fail("The shop didn't answer. Try again.");
      if (!json.ok) return fail(json.error ?? "That didn't go through. Please check and try again.");
      const text = DONE[name]?.(json.data) ?? "Saved.";
      setNote({ tone: "ok", text });
      setLast({ name, text, data: json.data });
      onChanged();
      return text;
    } catch {
      return fail("Can't reach the shop. Is the server still running?");
    } finally {
      setBusy(null);
    }
  }

  return { busy, note, last, setNote, run };
}

function NoteLine({ note }: { note: Note | null }) {
  if (!note) return null;
  return (
    <p className={`act-note ${note.tone}`} role="status">
      {note.text}
    </p>
  );
}

function rand(balance: unknown): string {
  return String(balance ?? "").replace(/[^\d.]/g, "");
}

interface Line {
  product: string;
  qty: string;
}

function blankLine(products: any[]): Line {
  return { product: products[0]?.name ?? "", qty: "" };
}

function LineRows({
  lines,
  setLines,
  products,
  qtyLabel,
  addLabel,
}: {
  lines: Line[];
  setLines: (lines: Line[]) => void;
  products: any[];
  qtyLabel: string;
  addLabel: string;
}) {
  return (
    <div className="line-rows">
      {lines.map((line, i) => (
        <div className="line-row" key={i}>
          <select
            aria-label="Product"
            value={line.product}
            onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, product: e.target.value } : l)))}
          >
            {products.map((p) => (
              <option key={p.id} value={p.name}>
                {p.name} ({p.stock} left)
              </option>
            ))}
          </select>
          <input
            aria-label={qtyLabel}
            type="number"
            min={0}
            inputMode="numeric"
            placeholder={qtyLabel}
            value={line.qty}
            onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, qty: e.target.value } : l)))}
          />
          {lines.length > 1 && (
            <button type="button" className="btn ghost" aria-label="Remove item" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
              ×
            </button>
          )}
        </div>
      ))}
      <button type="button" className="btn ghost add-line" onClick={() => setLines([...lines, blankLine(products)])}>
        + {addLabel}
      </button>
    </div>
  );
}

function itemsFrom(lines: Line[], field: "qty" | "remaining") {
  return lines
    .map((l) => ({ product: l.product, [field]: Number(l.qty) }))
    .filter((i) => i.product && Number.isFinite((i as any)[field]) && (i as any)[field] > 0);
}

const STOCK_MODES = [
  { id: "sale", label: "Log a sale", hint: "Cash sale. Takes the units off the shelf and adds them to today's sales." },
  { id: "delivery", label: "Delivery came in", hint: "Adds the units you received back onto the shelf." },
  { id: "count", label: "Stock count", hint: "Type how many are left. I work out how many sold since the last record." },
] as const;

type StockMode = (typeof STOCK_MODES)[number]["id"];

export function StockActions({ data, onChanged }: { data: any; onChanged: () => void }) {
  const products: any[] = data.products ?? [];
  const [mode, setMode] = useState<StockMode>("sale");
  const [lines, setLines] = useState<Line[]>([blankLine(products)]);
  const { busy, note, setNote, run } = useToolAction(onChanged);
  const active = STOCK_MODES.find((m) => m.id === mode)!;

  function switchMode(next: StockMode) {
    setMode(next);
    setLines([blankLine(products)]);
    setNote(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "count") {
      const items = itemsFrom(lines, "remaining");
      if (!items.length) return setNote({ tone: "bad", text: "Choose a product and type how many are left." });
      const message = await run(mode, "record_stock_count", { items });
      if (message) setLines([blankLine(products)]);
      return;
    }
    const items = itemsFrom(lines, "qty");
    if (!items.length) return setNote({ tone: "bad", text: "Choose at least one product and a quantity." });
    const message = await run(mode, mode === "sale" ? "record_sales" : "receive_stock", { items });
    if (message) setLines([blankLine(products)]);
  }

  return (
    <div className="panel act-panel">
      <h3>
        Update stock <small>saves to the same shop as WhatsApp</small>
      </h3>
      <div className="act-modes" role="tablist" aria-label="What are you updating?">
        {STOCK_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            className={mode === m.id ? "on" : ""}
            onClick={() => switchMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="act-hint">{active.hint}</p>
      <form className="act-form" onSubmit={submit}>
        <LineRows
          lines={lines}
          setLines={setLines}
          products={products}
          qtyLabel={mode === "count" ? "left on shelf" : "units"}
          addLabel={mode === "count" ? "another product" : "another item"}
        />
        <div className="act-submit">
          <button className="btn primary" type="submit" disabled={busy !== null}>
            {busy === mode ? "Saving…" : mode === "sale" ? "Record sale" : mode === "delivery" ? "Add delivery to stock" : "Save count"}
          </button>
          <NoteLine note={note} />
        </div>
      </form>
    </div>
  );
}

/** A small amount box that opens under one customer's row in the credit book. */
export function PaymentButton({ name, balance, onChanged, notify }: { name: string; balance: string; onChanged: () => void; notify?: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const { busy, note, setNote, run } = useToolAction(onChanged, notify);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setNote({ tone: "bad", text: "Type an amount bigger than zero." });
    const message = await run("pay", "record_credit_payment", { customer: name, amountRand: value });
    if (message) {
      setOpen(false);
      notify?.(message); // the row disappears when the balance is settled, so confirm outside the table too
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn pay-link" onClick={() => { setOpen(true); setAmount(rand(balance)); }}>
        Paid…
      </button>
    );
  }

  return (
    <form className="pay-inline" onSubmit={submit} title={note?.tone === "bad" ? note.text : undefined}>
      <span>R</span>
      <input
        aria-label={`Amount ${name} paid`}
        type="number"
        min={0}
        step="0.01"
        inputMode="decimal"
        value={amount}
        autoFocus
        onChange={(e) => { setAmount(e.target.value); setNote(null); }}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      />
      <button className="btn primary" type="submit" disabled={busy !== null}>{busy ? "…" : "Save"}</button>
      <button type="button" className="btn ghost" aria-label="Cancel payment" onClick={() => { setOpen(false); setNote(null); }}>×</button>
      {note?.tone === "ok" && <span className="pay-ok">✓</span>}
    </form>
  );
}

export function CreditActions({
  data,
  onChanged,
  reminderCustomer,
}: {
  data: any;
  onChanged: () => void;
  reminderCustomer?: string;
}) {
  const products: any[] = data.products ?? [];
  const rows: any[] = data.creditBook?.rows ?? [];
  const [customer, setCustomer] = useState("");
  const [lines, setLines] = useState<Line[]>([blankLine(products)]);
  const { busy, note, setNote, run } = useToolAction(onChanged);
  const [who, setWho] = useState(reminderCustomer ?? rows[0]?.name ?? "");
  const { busy: remindBusy, note: remindNote, last: remindLast, setNote: setRemindNote, run: runRemind } = useToolAction(onChanged);

  async function addCredit(e: React.FormEvent) {
    e.preventDefault();
    const name = customer.trim();
    if (!name) return setNote({ tone: "bad", text: "Whose book is this going on?" });
    const items = itemsFrom(lines, "qty");
    if (!items.length) return setNote({ tone: "bad", text: "Choose at least one product and a quantity." });
    const ok = await run("credit", "record_credit", { customer: name, items });
    if (ok) {
      setCustomer("");
      setLines([blankLine(products)]);
    }
  }

  const owing = rows.filter((r) => rand(r.balance) !== "0");
  const selected = owing.find((r) => r.name === who) ?? owing[0];

  return (
    <div className="act-grid">
      <div className="panel act-panel">
        <h3>
          Put it on the book <small>customer takes goods now, pays later</small>
        </h3>
        <form className="act-form" onSubmit={addCredit}>
          <input
            className="act-text"
            aria-label="Customer name"
            placeholder="Customer, e.g. Sipho"
            list="credit-customers"
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
          />
          <datalist id="credit-customers">
            {rows.map((r) => (
              <option key={r.name} value={r.name} />
            ))}
          </datalist>
          <LineRows lines={lines} setLines={setLines} products={products} qtyLabel="units" addLabel="another item" />
          <div className="act-submit">
            <button className="btn primary" type="submit" disabled={busy !== null}>
              {busy === "credit" ? "Saving…" : "Add to credit book"}
            </button>
            <NoteLine note={note} />
          </div>
        </form>
      </div>

      <div className="panel act-panel">
        <h3>
          Reminders <small>you approve before anything is sent</small>
        </h3>
        <p className="act-hint">Pick who owes you, then draft a message. Nothing goes out until you approve it.</p>
        <div className="act-form">
          <select className="act-text" aria-label="Who to remind" value={selected?.name ?? ""} onChange={(e) => { setWho(e.target.value); setRemindNote(null); }}>
            {owing.length ? owing.map((r) => (
              <option key={r.name} value={r.name}>{r.name} — {r.balance}</option>
            )) : <option value="">Nobody owes you</option>}
          </select>
          <div className="act-submit">
            <button
              className="btn"
              type="button"
              disabled={!selected || remindBusy !== null}
              onClick={() => selected && runRemind("draft", "draft_credit_reminder", { customer: selected.name })}
            >
              {remindBusy === "draft" ? "Drafting…" : "Draft reminder"}
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={!selected || remindBusy !== null}
              onClick={() => selected && runRemind("approve", "approve_credit_reminder", { customer: selected.name })}
            >
              {remindBusy === "approve" ? "Approving…" : "Approve latest draft"}
            </button>
          </div>
          <NoteLine note={remindNote} />
          {remindLast?.data?.text && (
            <div className={`reminder draft-preview${remindLast.name === "approve" ? " approved" : ""}`}>
              <div className="rh">
                <span>{remindLast.data.customer}</span>
                <span className={`st ${remindLast.name === "approve" ? "ok" : "warn"}`}>{remindLast.name === "approve" ? "Approved" : "Draft — not sent"}</span>
              </div>
              <p>{remindLast.data.text}</p>
              {remindLast.name === "approve" && remindLast.data.delivery && <small>{remindLast.data.delivery}</small>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Approve the reminder that is already showing on the page. */
export function ApproveReminderButton({ customer, onChanged, notify }: { customer: string; onChanged: () => void; notify?: (text: string) => void }) {
  const { busy, note, run } = useToolAction(onChanged, notify);

  async function approve() {
    const message = await run("approve", "approve_credit_reminder", { customer });
    if (message) notify?.(message);
  }

  return (
    <div className="act-submit remind-approve">
      <button className="btn primary" type="button" disabled={busy !== null} onClick={approve}>
        {busy === "approve" ? "Approving…" : "Approve reminder"}
      </button>
      <NoteLine note={note} />
    </div>
  );
}

export function ReceiveDeliveryButton({
  items,
  onChanged,
  notify,
}: {
  items: { product: string; qty: number }[];
  onChanged: () => void;
  notify?: (text: string) => void;
}) {
  const { busy, note, run } = useToolAction(onChanged, notify);
  const count = items.reduce((a, i) => a + i.qty, 0);

  async function receive() {
    const message = await run("receive", "receive_stock", { items: items.map((i) => ({ product: i.product, qty: i.qty })) });
    if (message) notify?.(message); // the list may empty out and take this panel with it
  }

  return (
    <div className="act-form">
      <div className="act-submit">
        <button className="btn primary" type="button" disabled={!items.length || busy !== null} onClick={receive}>
          {busy === "receive" ? "Adding to stock…" : `Delivery arrived — add ${count} item${count === 1 ? "" : "s"} to stock`}
        </button>
        <NoteLine note={note} />
      </div>
      <p className="act-hint">This only updates stock. It does not record money paid to the wholesaler.</p>
    </div>
  );
}
