import { clockTime, daysBetween, isSameDay, rand, shortDate, toCents, todayAt } from "./format";
import type { ToolInput } from "./schemas";
import type { ActionResult, Changes, Customer, Product, Snapshot } from "./types";

/**
 * The shop's business rules. Each action reads a Snapshot and returns either an error,
 * or data plus the Changes to save. Actions never save anything themselves, which keeps
 * them easy to test and lets any store (memory or Supabase) apply the changes atomically.
 */

export const OVERDUE_DAYS = 7;
export const RESTOCK_DAYS_COVER = 2.5;

const uid = () => crypto.randomUUID();

export function emptyChanges(): Changes {
  return {
    stockDeltas: [],
    customers: [],
    sales: [],
    creditEntries: [],
    payments: [],
    reminders: [],
    reminderStatus: [],
    powerAlerts: [],
    audit: [],
    agentEvents: [],
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();

export function findProduct(snap: Snapshot, query: string): Product | undefined {
  const q = norm(query);
  const singular = q.replace(/s$/, "");
  return snap.products.find((p) => {
    const names = [p.id, p.slug.replace(/-/g, " "), norm(p.name), norm(p.shortName)];
    return names.some((n) => n === q || n === singular || n.startsWith(q + " "));
  });
}

export function findCustomer(snap: Snapshot, query: string): Customer | undefined {
  const q = norm(query);
  return (
    snap.customers.find((c) => norm(c.name) === q) ??
    snap.customers.find((c) => norm(c.name).split(" ").includes(q) || q.split(" ").includes(norm(c.name)))
  );
}

const productList = (snap: Snapshot) => snap.products.map((p) => p.shortName).join(", ");

function resolveItems(snap: Snapshot, items: { product: string; qty: number }[], checkStock: boolean) {
  const merged = new Map<string, { product: Product; qty: number }>();
  for (const it of items) {
    const product = findProduct(snap, it.product);
    if (!product) return { error: `I don't know the product "${it.product}". This shop sells: ${productList(snap)}.` };
    const prev = merged.get(product.id);
    merged.set(product.id, { product, qty: (prev?.qty ?? 0) + it.qty });
  }
  const lines = [...merged.values()];
  if (checkStock) {
    for (const l of lines) {
      if (l.qty > l.product.stock) {
        return { error: `Only ${l.product.stock} ${l.product.shortName} in stock, so I can't record ${l.qty}.` };
      }
    }
  }
  return { lines };
}

const describeLines = (lines: { product: Product; qty: number }[]) =>
  lines.map((l) => `${l.qty} ${l.product.shortName}`).join(", ");

function lowStockAfter(snap: Snapshot, changes: Changes) {
  return snap.products
    .map((p) => ({ p, stock: p.stock + changes.stockDeltas.filter((d) => d.productId === p.id).reduce((a, d) => a + d.delta, 0) }))
    .filter(({ p, stock }) => stock <= p.minStock)
    .map(({ p, stock }) => ({ product: p.name, stock, minStock: p.minStock }));
}

function sell(snap: Snapshot, lines: { product: Product; qty: number }[], source: "cash" | "credit" | "count", customerId: string | null) {
  const changes = emptyChanges();
  for (const l of lines) {
    changes.stockDeltas.push({ productId: l.product.id, delta: -l.qty });
    changes.sales.push({
      id: uid(),
      productId: l.product.id,
      qty: l.qty,
      unitCents: l.product.sellCents,
      unitCostCents: l.product.costCents,
      source,
      customerId,
      createdAt: snap.now,
    });
  }
  return changes;
}

const audit = (snap: Snapshot, changes: Changes, tool: string, note: string) =>
  changes.audit.push({ id: uid(), tool, note, createdAt: snap.now });

// ---------- Credit book helpers ----------

export function customerBalance(snap: Snapshot, customerId: string) {
  return snap.creditEntries.filter((e) => e.customerId === customerId).reduce((a, e) => a + e.amountCents, 0);
}

/** Payments clear the oldest debts first. Returns when the oldest unpaid debt started. */
export function oldestUnpaid(snap: Snapshot, customerId: string): string | null {
  const entries = snap.creditEntries
    .filter((e) => e.customerId === customerId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let paid = -entries.filter((e) => e.amountCents < 0).reduce((a, e) => a + e.amountCents, 0);
  for (const e of entries.filter((x) => x.amountCents > 0)) {
    if (paid >= e.amountCents) paid -= e.amountCents;
    else return e.createdAt;
  }
  return null;
}

export function creditBook(snap: Snapshot) {
  return snap.customers
    .map((c) => {
      const balanceCents = customerBalance(snap, c.id);
      const since = oldestUnpaid(snap, c.id);
      const daysOwing = since ? daysBetween(since, snap.now) : 0;
      const limit = snap.settings?.overdueDays ?? OVERDUE_DAYS;
      return { customerId: c.id, name: c.name, balanceCents, balance: rand(balanceCents), since, sinceLabel: since ? shortDate(since) : null, daysOwing, overdue: balanceCents > 0 && daysOwing >= limit };
    })
    .filter((r) => r.balanceCents > 0)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.daysOwing - a.daysOwing);
}

// ---------- Reads ----------

export function getProducts(snap: Snapshot): ActionResult {
  return {
    ok: true,
    data: snap.products.map((p) => ({
      id: p.id,
      name: p.name,
      sellPrice: rand(p.sellCents),
      costPrice: rand(p.costCents),
      stock: p.stock,
      minStock: p.minStock,
    })),
  };
}

export function getInventory(snap: Snapshot): ActionResult {
  return { ok: true, data: snap.products.map((p) => ({ name: p.name, stock: p.stock, low: p.stock <= p.minStock })) };
}

export function getLowStock(snap: Snapshot): ActionResult {
  return { ok: true, data: lowStockAfter(snap, emptyChanges()) };
}

export function averageDailySales(snap: Snapshot, productId: string, days = 7) {
  const total = snap.sales
    .filter((s) => s.productId === productId)
    .filter((s) => {
      const ago = daysBetween(s.createdAt, snap.now);
      return ago >= 1 && ago <= days;
    })
    .reduce((a, s) => a + s.qty, 0);
  return total / days;
}

export function getRestockList(snap: Snapshot, input: ToolInput<"get_restock_list">): ActionResult {
  const budgetCents = input.budgetRand ? toCents(input.budgetRand) : null;
  const rows = snap.products
    .map((p) => {
      const avg = averageDailySales(snap, p.id);
      const target = Math.max(p.minStock, Math.ceil(avg * RESTOCK_DAYS_COVER));
      return { p, avg, need: Math.max(0, target - p.stock), priority: avg * p.sellCents };
    })
    .filter((r) => r.need > 0)
    .sort((a, b) => b.priority - a.priority);

  let totalCents = 0;
  const items = rows.map((r) => {
    let qty = r.need;
    let cutToFitBudget = false;
    if (budgetCents !== null && totalCents + qty * r.p.costCents > budgetCents) {
      qty = Math.max(0, Math.floor((budgetCents - totalCents) / r.p.costCents));
      cutToFitBudget = true;
    }
    const costCents = qty * r.p.costCents;
    totalCents += costCents;
    return {
      product: r.p.name,
      qty,
      unitCost: rand(r.p.costCents),
      costCents,
      cost: rand(costCents),
      avgDailySales: Math.round(r.avg * 10) / 10,
      cutToFitBudget,
    };
  });

  return {
    ok: true,
    data: {
      basedOn: "average daily sales over the last 7 days, enough for about 2.5 days",
      budget: budgetCents !== null ? rand(budgetCents) : null,
      budgetCents,
      items,
      totalCents,
      total: rand(totalCents),
      leftOverCents: budgetCents !== null ? budgetCents - totalCents : null,
      leftOver: budgetCents !== null ? rand(budgetCents - totalCents) : null,
    },
  };
}

export function getCreditBook(snap: Snapshot): ActionResult {
  const rows = creditBook(snap);
  const totalCents = rows.reduce((a, r) => a + r.balanceCents, 0);
  return {
    ok: true,
    data: {
      total: rand(totalCents),
      totalCents,
      customers: rows.map(({ name, balance, balanceCents, sinceLabel, daysOwing, overdue }) => ({ name, balance, balanceCents, since: sinceLabel, daysOwing, overdue })),
    },
  };
}

export function getDailySummary(snap: Snapshot): ActionResult {
  const today = snap.sales.filter((s) => isSameDay(s.createdAt, snap.now));
  const sum = (arr: typeof today, f: (s: (typeof today)[number]) => number) => arr.reduce((a, s) => a + f(s), 0);
  const cash = today.filter((s) => s.source !== "credit");
  const credit = today.filter((s) => s.source === "credit");
  const cashSalesCents = sum(cash, (s) => s.qty * s.unitCents);
  const creditSalesCents = sum(credit, (s) => s.qty * s.unitCents);
  const costOfSalesCents = sum(today, (s) => s.qty * s.unitCostCents);
  const totalSalesCents = cashSalesCents + creditSalesCents;
  const paidBackCents = snap.payments.filter((p) => isSameDay(p.createdAt, snap.now)).reduce((a, p) => a + p.amountCents, 0);
  const qtyByProduct = new Map<string, number>();
  today.forEach((s) => qtyByProduct.set(s.productId, (qtyByProduct.get(s.productId) ?? 0) + s.qty));
  const bestSellers = [...qtyByProduct.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([pid, qty]) => ({ product: snap.products.find((p) => p.id === pid)?.name ?? "?", qty }));

  return {
    ok: true,
    data: {
      date: shortDate(snap.now),
      transactions: today.length,
      totalSales: rand(totalSalesCents),
      totalSalesCents,
      cashSales: rand(cashSalesCents),
      cashSalesCents,
      creditSales: rand(creditSalesCents),
      creditSalesCents,
      costOfSales: rand(costOfSalesCents),
      costOfSalesCents,
      grossProfit: rand(totalSalesCents - costOfSalesCents),
      grossProfitCents: totalSalesCents - costOfSalesCents,
      creditPaidBack: rand(paidBackCents),
      creditPaidBackCents: paidBackCents,
      cashInTill: rand(cashSalesCents + paidBackCents),
      cashInTillCents: cashSalesCents + paidBackCents,
      bestSellers,
      lowStock: lowStockAfter(snap, emptyChanges()),
      note: "Gross profit is before rent, transport and other running costs.",
    },
  };
}

export function getPowerSchedule(snap: Snapshot): ActionResult {
  return {
    ok: true,
    data: {
      startsAt: todayAt(snap.now, "18:00"),
      endsAt: todayAt(snap.now, "20:30"),
      start: "18:00",
      end: "20:30",
      kind: "Load reduction",
      area: "Demo area",
      simulated: true,
      source: "Simulated schedule for the demo. Not live Eskom or municipal data.",
      alreadyAlerted: snap.powerAlerts.some((a) => isSameDay(a.createdAt, snap.now)),
    },
  };
}

// ---------- Writes ----------

export function recordSales(snap: Snapshot, input: ToolInput<"record_sales">): ActionResult {
  const r = resolveItems(snap, input.items, true);
  if ("error" in r) return { ok: false, error: r.error! };
  const changes = sell(snap, r.lines, "cash", null);
  const totalCents = r.lines.reduce((a, l) => a + l.qty * l.product.sellCents, 0);
  audit(snap, changes, "record_sales", describeLines(r.lines));
  return { ok: true, changes, data: { recorded: describeLines(r.lines), total: rand(totalCents), totalCents, lowStock: lowStockAfter(snap, changes) } };
}

export function recordStockCount(snap: Snapshot, input: ToolInput<"record_stock_count">): ActionResult {
  const lines: { product: Product; qty: number }[] = [];
  for (const it of input.items) {
    const product = findProduct(snap, it.product);
    if (!product) return { ok: false, error: `I don't know the product "${it.product}". This shop sells: ${productList(snap)}.` };
    if (it.remaining > product.stock) {
      return { ok: false, error: `You counted ${it.remaining} ${product.shortName}, but the records say ${product.stock}. Did a delivery come in? Record it first.` };
    }
    if (product.stock - it.remaining > 0) lines.push({ product, qty: product.stock - it.remaining });
  }
  if (!lines.length) return { ok: true, data: { sold: "nothing", lowStock: lowStockAfter(snap, emptyChanges()) } };
  const changes = sell(snap, lines, "count", null);
  audit(snap, changes, "record_stock_count", `sold ${describeLines(lines)} (from count)`);
  return { ok: true, changes, data: { sold: describeLines(lines), lowStock: lowStockAfter(snap, changes) } };
}

export function receiveStock(snap: Snapshot, input: ToolInput<"receive_stock">): ActionResult {
  const r = resolveItems(snap, input.items, false);
  if ("error" in r) return { ok: false, error: r.error! };
  const changes = emptyChanges();
  r.lines.forEach((l) => changes.stockDeltas.push({ productId: l.product.id, delta: l.qty }));
  audit(snap, changes, "receive_stock", describeLines(r.lines));
  return { ok: true, changes, data: { received: describeLines(r.lines) } };
}

export function recordCredit(snap: Snapshot, input: ToolInput<"record_credit">): ActionResult {
  const r = resolveItems(snap, input.items, true);
  if ("error" in r) return { ok: false, error: r.error! };
  let customer = findCustomer(snap, input.customer);
  const isNew = !customer;
  const changes = sell(snap, r.lines, "credit", null);
  if (!customer) {
    customer = { id: uid(), name: input.customer.trim().replace(/\b\w/g, (c) => c.toUpperCase()) };
    changes.customers.push(customer);
  }
  changes.sales.forEach((s) => (s.customerId = customer!.id));
  const amountCents = r.lines.reduce((a, l) => a + l.qty * l.product.sellCents, 0);
  changes.creditEntries.push({ id: uid(), customerId: customer.id, amountCents, description: describeLines(r.lines), createdAt: snap.now });
  const balanceCents = customerBalance(snap, customer.id) + amountCents;
  audit(snap, changes, "record_credit", `${customer.name} +${rand(amountCents)}`);
  return {
    ok: true,
    changes,
    data: { customer: customer.name, newCustomer: isNew, items: describeLines(r.lines), amount: rand(amountCents), balance: rand(balanceCents), lowStock: lowStockAfter(snap, changes) },
  };
}

export function recordCreditPayment(snap: Snapshot, input: ToolInput<"record_credit_payment">): ActionResult {
  const customer = findCustomer(snap, input.customer);
  if (!customer) return { ok: false, error: `${input.customer} isn't in the credit book. People in the book: ${snap.customers.map((c) => c.name).join(", ")}.` };
  const amountCents = toCents(input.amountRand);
  const balanceCents = customerBalance(snap, customer.id);
  if (balanceCents <= 0) return { ok: false, error: `${customer.name} doesn't owe anything.` };
  if (amountCents > balanceCents) return { ok: false, error: `${customer.name} only owes ${rand(balanceCents)}, so I can't record ${rand(amountCents)}. Please check the amount.` };
  const changes = emptyChanges();
  changes.creditEntries.push({ id: uid(), customerId: customer.id, amountCents: -amountCents, description: "paid", createdAt: snap.now });
  changes.payments.push({ id: uid(), customerId: customer.id, amountCents, createdAt: snap.now });
  audit(snap, changes, "record_credit_payment", `${customer.name} -${rand(amountCents)}`);
  return { ok: true, changes, data: { customer: customer.name, paid: rand(amountCents), balance: rand(balanceCents - amountCents) } };
}

/** Current deterministic draft text. Reading it never creates ids or changes records. */
export function currentCreditReminderText(snap: Snapshot, customer: Customer): string {
  const balanceCents = customerBalance(snap, customer.id);
  const since = oldestUnpaid(snap, customer.id);
  return `Hi ${customer.name}, it's ${snap.shop.ownerName} from ${snap.shop.name}. Just a friendly reminder that your book balance is ${rand(balanceCents)}${since ? ` (since ${shortDate(since)})` : ""}. You can pay at the shop any time. Thank you!`;
}

export function draftCreditReminder(snap: Snapshot, input: ToolInput<"draft_credit_reminder">): ActionResult {
  const customer = findCustomer(snap, input.customer);
  if (!customer) return { ok: false, error: `${input.customer} isn't in the credit book.` };
  const balanceCents = customerBalance(snap, customer.id);
  if (balanceCents <= 0) return { ok: false, error: `${customer.name} doesn't owe anything, so there's nothing to remind them about.` };
  const text = currentCreditReminderText(snap, customer);
  const changes = emptyChanges();
  const reminder = { id: uid(), customerId: customer.id, text, status: "draft" as const, createdAt: snap.now };
  changes.reminders.push(reminder);
  audit(snap, changes, "draft_credit_reminder", customer.name);
  return { ok: true, changes, data: { reminderId: reminder.id, customer: customer.name, text, status: "draft", needsOwnerApproval: true } };
}

export function approveCreditReminder(snap: Snapshot, input: ToolInput<"approve_credit_reminder">): ActionResult {
  const customer = findCustomer(snap, input.customer);
  if (!customer) return { ok: false, error: `${input.customer} isn't in the credit book.` };
  const reminders = snap.reminders.filter((r) => r.customerId === customer.id);
  // Match the dashboard: on the frozen demo clock, later insertion wins a tie.
  const latest = reminders.reduce<(typeof reminders)[number] | undefined>(
    (best, r) => (!best || r.createdAt >= best.createdAt ? r : best), undefined,
  );
  const draft = input.reminderId
    ? reminders.find((r) => r.id === input.reminderId && r.status === "draft")
    : reminders.filter((r) => r.status === "draft").reduce<(typeof reminders)[number] | undefined>(
        (best, r) => (!best || r.createdAt >= best.createdAt ? r : best), undefined,
      );
  if (input.reminderId && (!draft || latest?.id !== input.reminderId)) {
    return { ok: false, error: "That reminder is no longer the current draft for this customer. Refresh the shop and review the saved draft again." };
  }
  if (!draft) return { ok: false, error: `There's no reminder draft for ${customer.name}. Ask me to draft one first.` };
  if (customerBalance(snap, customer.id) <= 0 || draft.text !== currentCreditReminderText(snap, customer)) {
    return { ok: false, error: "The credit or shop details changed after this reminder was drafted. Create a fresh draft and review it before approving." };
  }
  const changes = emptyChanges();
  changes.reminderStatus.push({ id: draft.id, status: "approved" });
  audit(snap, changes, "approve_credit_reminder", `reminder to ${customer.name} (owner approved)`);
  return { ok: true, changes, data: { reminderId: draft.id, customer: customer.name, status: "approved", text: draft.text, delivery: "Sending on WhatsApp is not switched on yet." } };
}

export function createPowerAlert(snap: Snapshot): ActionResult {
  const sched = getPowerSchedule(snap);
  if (!sched.ok) return sched;
  const s = sched.data as { startsAt: string; endsAt: string; kind: string; start: string; end: string };
  const changes = emptyChanges();
  changes.powerAlerts.push({ id: uid(), startsAt: s.startsAt, endsAt: s.endsAt, kind: s.kind, simulated: true, createdAt: snap.now });
  audit(snap, changes, "create_power_alert", `${s.start}-${s.end} (simulated)`);
  const fridge = snap.products.find((p) => p.slug === "milk");
  const checklist = [
    snap.shop.hasFridge && fridge ? `Keep the fridge closed. Your ${fridge.stock} bottles of milk stay cold for about 4 hours if you don't open it.` : null,
    "Charge the card machine and your phone now.",
    "Put a torch or candles by the till.",
    `Take card payments before ${s.start} in case the network drops.`,
  ].filter(Boolean);
  return { ok: true, changes, data: { start: s.start, end: s.end, kind: s.kind, simulated: true, sentAt: clockTime(snap.now), checklist } };
}
