"use client";

import React, { useId, useRef, useState } from "react";
import { previewRand, previewShopEffect, readRecordedRand, validatePaymentAmount, validateShopLines, type ShopActionLine as Line, type ShopEffectPreview } from "./shop-action-validation";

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
  draft_credit_reminder: (d) => `Draft reminder for ${d.customer} is ready for review.`,
  approve_credit_reminder: (d) => `Reminder to ${d.customer} is approved. ${d.delivery ?? ""}`.trim(),
};

function useToolAction(onChanged: () => void, notify?: (text: string) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);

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
      if (!json) return fail("The result could not be confirmed. Check the shop records before trying again.");
      if (!json.ok) return fail(json.error ?? "The result could not be confirmed. Check the shop records before trying again.");
      const text = DONE[name]?.(json.data) ?? "Saved.";
      setNote({ tone: "ok", text });
      onChanged();
      return text;
    } catch {
      return fail("The result could not be confirmed. Check the connection and shop records before trying again.");
    } finally {
      setBusy(null);
    }
  }

  return { busy, note, setNote, run };
}

function NoteLine({ note, id }: { note: Note | null; id?: string }) {
  if (!note) return null;
  return (
    <p id={id} className={`act-note ${note.tone}`} role={note.tone === "bad" ? "alert" : "status"}>
      {note.text}
    </p>
  );
}

function rand(balance: unknown): string {
  return String(balance ?? "").replace(/[^\d.]/g, "");
}

function blankLine(products: any[]): Line {
  return { product: products[0]?.name ?? "", qty: "" };
}

function EffectPreview({ preview, customer }: { preview: ShopEffectPreview | null; customer?: string }) {
  if (!preview) return null;
  const kind = preview.mode === "credit" ? "Customer credit sale" : preview.mode === "delivery" ? "Stock receipt" : preview.mode === "count" ? "Remaining-stock count" : "Cash sale";
  return (
    <section className="effect-preview" aria-label="Effect preview">
      <div className="effect-preview-heading"><strong>If you record this</strong><span>{kind}{preview.mode === "credit" && customer?.trim() ? ` · ${customer.trim()}` : ""}</span></div>
      <ul className="effect-preview-list">
        {preview.rows.map(row => <li key={row.product}>
          <span><strong>{row.product}</strong> · {row.quantity} {preview.mode === "count" ? "counted remaining" : "units"}{preview.mode !== "delivery" ? ` · ${previewRand(row.priceCents)} each` : ""}</span>
          <span>Stock after: <strong>{row.stockAfter ?? "Not available"}</strong></span>
        </li>)}
      </ul>
      {preview.mode === "count" && <p className="effect-preview-note">Saving a lower count records the difference as cash sales. Use this only when those units were sold.</p>}
      {preview.mode === "delivery" ? <p className="effect-preview-note">Updates stock only. No supplier payment or supplier debt is recorded.</p> : <dl className="effect-preview-totals">
        <div><dt>Sales added</dt><dd>{previewRand(preview.salesCents)}</dd></div>
        <div><dt>Cash received added</dt><dd>{previewRand(preview.cashCents)}</dd></div>
        {preview.mode === "credit" && <div><dt>Customer debt added</dt><dd>{previewRand(preview.customerDebtCents)}</dd></div>}
      </dl>}
      <p className="effect-preview-note">{preview.issue ?? "Preview from the current shop records. Final values are confirmed when saved."}</p>
    </section>
  );
}

function LineRows({
  lines,
  setLines,
  products,
  qtyLabel,
  addLabel,
  field = "qty",
  disabled = false,
  describedBy,
}: {
  lines: Line[];
  setLines: (lines: Line[]) => void;
  products: any[];
  qtyLabel: string;
  addLabel: string;
  field?: "qty" | "remaining";
  disabled?: boolean;
  describedBy?: string;
}) {
  const fieldsId = useId();
  return (
    <div className="line-rows">
      {lines.map((line, i) => (
        <div className="line-row" key={i}>
          <label className="line-field" htmlFor={`${fieldsId}-product-${i}`}>
            <span>Product</span>
            <select
              id={`${fieldsId}-product-${i}`}
              value={line.product}
              aria-describedby={describedBy}
              disabled={disabled || !products.length}
              required
              onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, product: e.target.value } : l)))}
            >
              {!products.length && <option value="">No products available</option>}
              {products.map((p) => (
                <option key={p.id} value={p.name}>{p.name} ({p.stock} left)</option>
              ))}
            </select>
          </label>
          <label className="line-field" htmlFor={`${fieldsId}-qty-${i}`}>
            <span>{qtyLabel}</span>
            <input
              id={`${fieldsId}-qty-${i}`}
              type="number"
              min={field === "remaining" ? 0 : 1}
              max={field === "remaining" ? 10000 : 1000}
              step={1}
              inputMode="numeric"
              aria-describedby={describedBy}
              required
              disabled={disabled || !products.length}
              value={line.qty}
              onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, qty: e.target.value } : l)))}
            />
          </label>
          {lines.length > 1 && (
            <button type="button" className="btn ghost" aria-label={`Remove item ${i + 1}`} disabled={disabled} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
              ×
            </button>
          )}
        </div>
      ))}
      <button type="button" className="btn ghost add-line" disabled={disabled || !products.length || lines.length >= 20} onClick={() => setLines([...lines, blankLine(products)])}>
        + {addLabel}
      </button>
    </div>
  );
}

const STOCK_MODES = [
  { id: "sale", label: "Log a sale", hint: "Cash sale. Takes the units off the shelf and adds them to today's sales." },
  { id: "delivery", label: "Delivery came in", hint: "Adds the units you received back onto the shelf." },
  { id: "count", label: "Stock count", hint: "Count the units remaining. A lower count records the difference as cash sales." },
] as const;

type StockMode = (typeof STOCK_MODES)[number]["id"];

export function StockActions({ data, onChanged }: { data: any; onChanged: () => void }) {
  const products: any[] = data.products ?? [];
  const [mode, setMode] = useState<StockMode>("sale");
  const [lines, setLines] = useState<Line[]>([blankLine(products)]);
  const { busy, note, setNote, run } = useToolAction(onChanged);
  const active = STOCK_MODES.find((m) => m.id === mode)!;
  const modeId = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const noteId = `${modeId}-note`;
  const preview = previewShopEffect(lines, products, mode);

  function switchMode(next: StockMode) {
    if (busy !== null || next === mode) return;
    setMode(next);
    setLines([blankLine(products)]);
    setNote(null);
  }

  function navigateModes(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const destination = event.key === "ArrowRight" ? (index + 1) % STOCK_MODES.length
      : event.key === "ArrowLeft" ? (index - 1 + STOCK_MODES.length) % STOCK_MODES.length
        : event.key === "Home" ? 0
          : event.key === "End" ? STOCK_MODES.length - 1 : null;
    if (destination === null || busy !== null) return;
    event.preventDefault();
    tabs.current[destination]?.focus();
    switchMode(STOCK_MODES[destination].id);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "count") {
      const result = validateShopLines(lines, "remaining");
      if (!result.ok) return setNote({ tone: "bad", text: result.error });
      const message = await run(mode, "record_stock_count", { items: result.items });
      if (message) setLines([blankLine(products)]);
      return;
    }
    const result = validateShopLines(lines, "qty");
    if (!result.ok) return setNote({ tone: "bad", text: result.error });
    const message = await run(mode, mode === "sale" ? "record_sales" : "receive_stock", { items: result.items });
    if (message) setLines([blankLine(products)]);
  }

  return (
    <div className="panel act-panel">
      <h3>
        Update stock <small>saves to the same shop records as Shop chat</small>
      </h3>
      <div className="act-modes" role="tablist" aria-label="What are you updating?">
        {STOCK_MODES.map((m, index) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            id={`${modeId}-tab-${m.id}`}
            ref={(element) => { tabs.current[index] = element; }}
            aria-selected={mode === m.id}
            aria-controls={`${modeId}-panel`}
            tabIndex={mode === m.id ? 0 : -1}
            disabled={busy !== null}
            className={mode === m.id ? "on" : ""}
            onClick={() => switchMode(m.id)}
            onKeyDown={(event) => navigateModes(event, index)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div className="stock-mode-panel" role="tabpanel" id={`${modeId}-panel`} aria-labelledby={`${modeId}-tab-${mode}`}>
      <p className="act-hint">{active.hint}</p>
      <form className="act-form" onSubmit={submit} noValidate>
        <LineRows
          lines={lines}
          setLines={setLines}
          products={products}
          qtyLabel={mode === "count" ? "Count remaining" : "Quantity"}
          addLabel={mode === "count" ? "another product" : "another item"}
          field={mode === "count" ? "remaining" : "qty"}
          disabled={busy !== null}
          describedBy={note?.tone === "bad" ? noteId : undefined}
        />
        <EffectPreview preview={preview} />
        <div className="act-submit">
          <button className="btn primary" type="submit" disabled={busy !== null || !products.length}>
            {busy === mode ? "Saving…" : mode === "sale" ? "Record sale" : mode === "delivery" ? "Add delivery to stock" : "Save count"}
          </button>
          <NoteLine note={note} id={noteId} />
        </div>
      </form>
      </div>
    </div>
  );
}

/** A small amount box that opens under one customer's row in the credit book. */
export function PaymentButton({ name, balance, onChanged, notify }: { name: string; balance: string; onChanged: () => void; notify?: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const { busy, note, setNote, run } = useToolAction(onChanged, notify);
  const amountId = useId();
  const noteId = `${amountId}-note`;
  const payment = validatePaymentAmount(amount);
  const currentBalance = readRecordedRand(balance);
  const paymentCents = payment.ok ? Math.round(payment.amountRand * 100) : null;
  const remainingBalance = currentBalance !== null && paymentCents !== null && paymentCents <= currentBalance ? currentBalance - paymentCents : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const result = validatePaymentAmount(amount);
    if (!result.ok) return setNote({ tone: "bad", text: result.error });
    const message = await run("pay", "record_credit_payment", { customer: name, amountRand: result.amountRand });
    if (message) {
      setOpen(false);
      notify?.(message); // the row disappears when the balance is settled, so confirm outside the table too
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn pay-link" aria-label={`Record payment from ${name}`} onClick={() => { setOpen(true); setAmount(rand(balance)); }}>
        Paid…
      </button>
    );
  }

  return (
    <form className="pay-inline" onSubmit={submit} noValidate>
      <label className="pay-label" htmlFor={amountId}>Amount paid (R)</label>
      <input
        id={amountId}
        aria-label={`Amount ${name} paid`}
        aria-describedby={note ? noteId : undefined}
        aria-invalid={note?.tone === "bad" || undefined}
        type="number"
        min={0}
        step="0.01"
        inputMode="decimal"
        value={amount}
        disabled={busy !== null}
        autoFocus
        onChange={(e) => { setAmount(e.target.value); setNote(null); }}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      />
      {payment.ok && <p className="pay-effect">{currentBalance !== null && paymentCents! > currentBalance
        ? `The amount is above the recorded balance of ${previewRand(currentBalance)}. Check the amount before saving.`
        : `If saved: repayment ${previewRand(paymentCents)} increases cash received; sales stay unchanged. ${name} would owe ${previewRand(remainingBalance)}.`}</p>}
      <button className="btn primary" type="submit" disabled={busy !== null}>{busy ? "…" : "Save"}</button>
      <button type="button" className="btn ghost" aria-label="Cancel payment" disabled={busy !== null} onClick={() => { setOpen(false); setNote(null); }}>×</button>
      <NoteLine note={note} id={noteId} />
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
  const { busy: remindBusy, note: remindNote, setNote: setRemindNote, run: runRemind } = useToolAction(onChanged);
  const formId = useId();
  const noteId = `${formId}-note`;
  const preview = previewShopEffect(lines, products, "credit");

  async function addCredit(e: React.FormEvent) {
    e.preventDefault();
    const name = customer.trim();
    if (!name) return setNote({ tone: "bad", text: "Whose book is this going on?" });
    const result = validateShopLines(lines, "qty");
    if (!result.ok) return setNote({ tone: "bad", text: result.error });
    const ok = await run("credit", "record_credit", { customer: name, items: result.items });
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
        <form className="act-form" onSubmit={addCredit} noValidate>
          <label className="form-field-label" htmlFor={`${formId}-customer`}>Customer name</label>
          <input
            id={`${formId}-customer`}
            className="act-text"
            aria-label="Customer name"
            aria-describedby={note?.tone === "bad" ? noteId : undefined}
            placeholder="Customer, e.g. Sipho"
            list={`${formId}-customers`}
            maxLength={60}
            required
            disabled={busy !== null}
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
          />
          <datalist id={`${formId}-customers`}>
            {rows.map((r) => (
              <option key={r.name} value={r.name} />
            ))}
          </datalist>
          <LineRows lines={lines} setLines={setLines} products={products} qtyLabel="Quantity" addLabel="another item" disabled={busy !== null} describedBy={note?.tone === "bad" ? noteId : undefined} />
          <EffectPreview preview={preview} customer={customer} />
          <div className="act-submit">
            <button className="btn primary" type="submit" disabled={busy !== null || !products.length}>
              {busy === "credit" ? "Saving…" : "Add to credit book"}
            </button>
            <NoteLine note={note} id={noteId} />
          </div>
        </form>
      </div>

      <div className="panel act-panel">
        <h3>
          Draft a reminder <small>prepare a message to review</small>
        </h3>
        <p className="act-hint">Choose a customer. The saved draft appears in Reminder review before you approve it. Customer delivery is unavailable.</p>
        <div className="act-form">
          <label className="form-field-label" htmlFor={`${formId}-remind`}>Customer to remind</label>
          <select id={`${formId}-remind`} className="act-text" aria-label="Who to remind" value={selected?.name ?? ""} disabled={remindBusy !== null} onChange={(e) => { setWho(e.target.value); setRemindNote(null); }}>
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
          </div>
          <NoteLine note={remindNote} />
        </div>
      </div>
    </div>
  );
}

/** Approve the reminder that is already showing on the page. */
export function ApproveReminderButton({ customer, reminderId, onChanged, notify }: { customer: string; reminderId?: string; onChanged: () => void; notify?: (text: string) => void }) {
  const { busy, note, run } = useToolAction(onChanged, notify);

  async function approve() {
    const message = await run("approve", "approve_credit_reminder", { customer, ...(reminderId ? { reminderId } : {}) });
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

/** Save a fresh draft when the reviewed text no longer matches the credit record. */
export function DraftReminderButton({ customer, onChanged, notify }: { customer: string; onChanged: () => void; notify?: (text: string) => void }) {
  const { busy, note, run } = useToolAction(onChanged, notify);

  async function refreshDraft() {
    const message = await run("draft", "draft_credit_reminder", { customer });
    if (message) notify?.(message);
  }

  return (
    <div className="act-submit remind-refresh">
      <button className="btn" type="button" disabled={busy !== null} onClick={refreshDraft}>
        {busy === "draft" ? "Refreshing draft…" : "Refresh draft"}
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
