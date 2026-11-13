import * as A from "./actions";
import { clockTime, isSameDay, rand, shortDate } from "./format";
import type { Snapshot } from "./types";

/** Everything the web dashboard shows, computed from one snapshot. */
export function dashboardData(snap: Snapshot, budgetRand?: number) {
  const summary = A.getDailySummary(snap);
  const restock = A.getRestockList(snap, { budgetRand });
  const power = A.getPowerSchedule(snap);
  const book = A.creditBook(snap);
  const owing = new Set(book.map((r) => r.customerId));
  // A reminder only matters while the customer still owes money. Once they pay, hide the stale draft.
  // On equal timestamps (the demo clock is frozen) the later action wins.
  const latestReminder = snap.reminders
    .filter((r) => owing.has(r.customerId))
    .reduce<(typeof snap.reminders)[number] | undefined>((best, r) => (!best || r.createdAt >= best.createdAt ? r : best), undefined);
  const reminderCustomer = latestReminder && snap.customers.find((c) => c.id === latestReminder.customerId);

  return {
    shop: snap.shop,
    today: shortDate(snap.now),
    products: snap.products.map((p) => ({
      id: p.id,
      name: p.name,
      stock: p.stock,
      minStock: p.minStock,
      sell: rand(p.sellCents),
      cost: rand(p.costCents),
      low: p.stock <= p.minStock,
    })),
    summary: summary.ok ? summary.data : null,
    creditBook: {
      totalCents: book.reduce((a, r) => a + r.balanceCents, 0),
      total: rand(book.reduce((a, r) => a + r.balanceCents, 0)),
      overdueCount: book.filter((r) => r.overdue).length,
      rows: book.map((r) => ({ name: r.name, balance: r.balance, since: r.sinceLabel, overdue: r.overdue })),
    },
    reminder: latestReminder
      ? {
          id: latestReminder.id,
          customer: reminderCustomer?.name ?? "?",
          text: latestReminder.text,
          status: latestReminder.status,
          stale: !reminderCustomer || latestReminder.text !== A.currentCreditReminderText(snap, reminderCustomer),
        }
      : null,
    restock: restock.ok ? restock.data : null,
    power: power.ok ? { ...(power.data as object), alertSentToday: snap.powerAlerts.some((a) => isSameDay(a.createdAt, snap.now)) } : null,
    audit: snap.audit.slice(0, 30).map((a) => ({ time: clockTime(a.createdAt), tool: a.tool, note: a.note })),
    autopilot: [...snap.agentEvents]
      .reverse() // newest first, even when two checks share the same minute
      .filter((e) => isSameDay(e.createdAt, snap.now))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((e) => ({ id: e.id, createdAt: e.createdAt, time: clockTime(e.createdAt), trigger: e.trigger, reasoning: e.reasoning, actions: e.actions })),
    clock: { time: clockTime(snap.now), demo: snap.demoClock !== null },
    settings: snap.settings,
    waitingForOk: new Set(snap.reminders.filter((r) => r.status === "draft" && owing.has(r.customerId)).map((r) => r.customerId)).size,
  };
}

export type DashboardData = ReturnType<typeof dashboardData>;
