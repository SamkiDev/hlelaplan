import * as A from "@/lib/shop/actions";
import { emptyChanges } from "@/lib/shop/actions";
import { clockTime, dayKey, isSameDay } from "@/lib/shop/format";
import { runTool } from "@/lib/shop/tools";
import type { ActionResult, AgentEvent, ChatMessage, ShopStore, Snapshot, TraceStep } from "@/lib/shop/types";
import type { Agent } from "./types";

/**
 * Autopilot: HlelaPlan checking on the shop by itself and messaging the owner when
 * something needs attention, without being asked.
 *
 * The checks (when to act) are plain code, so they're predictable. What to say and which
 * tools to use is done by the agent: Grok in the real demo, templates in mock mode.
 * Runs when the demo clock moves, after every owner message, and from a scheduler (GET /api/autopilot).
 */

export type TriggerId = "morning_briefing" | "overdue_credit" | "power_warning" | "closing_cashup" | "closing_nudge";

interface Task {
  trigger: TriggerId;
  label: string;
  reasoning: string;
  /** What Grok is asked to do in autopilot mode. */
  grokTask: string;
  mock: (call: Caller) => Promise<string>;
}

type Caller = (tool: string, input?: unknown) => Promise<ActionResult>;

export const TRIGGER_LABELS: Record<TriggerId, string> = {
  morning_briefing: "Morning briefing",
  overdue_credit: "Overdue credit",
  power_warning: "Power warning",
  closing_cashup: "Closing cash-up",
  closing_nudge: "Closing reminder",
};

const minutesOfDay = (iso: string) => {
  const [h, m] = clockTime(iso).split(":").map(Number);
  return h * 60 + m;
};

const doneToday = (snap: Snapshot, trigger: TriggerId) =>
  snap.agentEvents.some((e) => e.trigger === trigger && isSameDay(e.createdAt, snap.now));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const d = (r: ActionResult): any => (r.ok ? r.data : {});

/** Works out which checks are due right now, and why. */
export function dueTasks(snap: Snapshot): Task[] {
  const tasks: Task[] = [];
  const mins = minutesOfDay(snap.now);
  const time = clockTime(snap.now);
  const owner = snap.shop.ownerName;
  const auth = snap.settings;

  // 1. Morning briefing, from 07:00
  if (auth.morningBriefing && mins >= 7 * 60 && mins < 12 * 60 && !doneToday(snap, "morning_briefing")) {
    const low = A.getLowStock(snap);
    const lowCount = (d(low) as unknown[]).length;
    tasks.push({
      trigger: "morning_briefing",
      label: TRIGGER_LABELS.morning_briefing,
      reasoning: `It's ${time}, opening time. Checked stock (${lowCount} item${lowCount === 1 ? "" : "s"} low), the credit book and the last 7 days of sales.`,
      grokTask: `It's ${time}, opening time. Send ${owner} a short morning briefing: low stock, what to buy today (use get_restock_list), and how much people owe (get_credit_book).`,
      mock: async (call) => {
        const lowR = await call("get_low_stock");
        const list = await call("get_restock_list");
        const book = await call("get_credit_book");
        const lowItems = d(lowR) as { product: string; stock: number; minStock: number }[];
        const buy = (d(list).items as { product: string; qty: number; cost: string }[]).filter((i) => i.qty > 0);
        const lines = [`Good morning ${owner}! Here's your shop before you open:`];
        if (lowItems.length) lines.push(...lowItems.map((l) => `- **Low:** ${l.product} (${l.stock} left, minimum ${l.minStock})`));
        if (buy.length) lines.push(`- **Buy today:** ${buy.map((b) => `${b.qty} ${b.product}`).join(", ")} (about ${d(list).total})`);
        lines.push(`- **Owed to you:** ${d(book).total}, ${(d(book).customers as { overdue: boolean }[]).filter((c) => c.overdue).length} overdue`);
        lines.push("", "Tell me your sales at closing and I'll do the cash-up.");
        return lines.join("\n");
      },
    });
  }

  // 2. Overdue credit: draft a reminder for the most overdue customer.
  //    The owner approves it, unless she has given HlelaPlan the authority to approve reminders itself.
  if (auth.overdueReminders && mins >= 7 * 60 && !doneToday(snap, "overdue_credit")) {
    const recentlyReminded = (customerId: string) =>
      snap.reminders.some((r) => r.customerId === customerId && Date.parse(snap.now) - Date.parse(r.createdAt) < 3 * 86_400_000);
    const top = A.creditBook(snap).find((c) => c.overdue && !recentlyReminded(c.customerId));
    if (top) {
      const selfApprove = auth.autoApproveReminders;
      tasks.push({
        trigger: "overdue_credit",
        label: TRIGGER_LABELS.overdue_credit,
        reasoning: `${top.name} has owed ${top.balance} for ${top.daysOwing} days (limit ${auth.overdueDays}) and hasn't had a reminder.${selfApprove ? " Authority allows approving reminders without asking." : " Reminders need the owner's OK."}`,
        grokTask: selfApprove
          ? `${top.name} has owed ${top.balance} for ${top.daysOwing} days. ${owner} allows you to approve reminders yourself: draft one with draft_credit_reminder, approve it with approve_credit_reminder, then tell ${owner} what you did.`
          : `${top.name} has owed ${top.balance} for ${top.daysOwing} days. Draft a polite reminder with draft_credit_reminder, show ${owner} the text and ask for approval. Do not approve it yourself.`,
        mock: async (call) => {
          const r = await call("draft_credit_reminder", { customer: top.name });
          if (!r.ok) return `I wanted to draft a reminder for ${top.name}, but: ${r.error}`;
          if (selfApprove) {
            const a = await call("approve_credit_reminder", { customer: top.name });
            if (a.ok) {
              return `**${top.name}** owes **${top.balance}** and it's been ${top.daysOwing} days. You've allowed me to approve reminders, so I approved this one:\n> ${d(r).text}\n\n_Sending to customers on WhatsApp isn't switched on yet._`;
            }
          }
          return `I noticed **${top.name}** owes **${top.balance}** and it's been ${top.daysOwing} days. I drafted a friendly reminder:\n> ${d(r).text}\n\nReply **"Yebo, send it"** to approve. I won't send anything without your OK.`;
        },
      });
    }
  }

  // 3. Power warning, within 2 hours of a (simulated) interruption
  const sched = d(A.getPowerSchedule(snap));
  const minsToOutage = (Date.parse(sched.startsAt) - Date.parse(snap.now)) / 60_000;
  if (auth.powerWarnings && minsToOutage > 0 && minsToOutage <= 120 && !sched.alreadyAlerted && !doneToday(snap, "power_warning")) {
    const milk = snap.products.find((p) => p.slug === "milk");
    tasks.push({
      trigger: "power_warning",
      label: TRIGGER_LABELS.power_warning,
      reasoning: `Simulated schedule shows ${sched.kind.toLowerCase()} at ${sched.start}, ${Math.round(minsToOutage)} minutes away.${snap.shop.hasFridge && milk ? ` The shop has a fridge with ${milk.stock} milk.` : ""}`,
      grokTask: `A simulated power interruption starts at ${sched.start} (${Math.round(minsToOutage)} minutes away). Use create_power_alert and send ${owner} the preparation checklist. Say the schedule is simulated.`,
      mock: async (call) => {
        const r = await call("create_power_alert");
        if (!r.ok) return `I couldn't prepare the power alert: ${r.error}`;
        const a = d(r);
        return [`**Power alert · simulated schedule**`, `Heads up ${owner}, power goes off **${a.start}–${a.end}** today (${String(a.kind).toLowerCase()}).`, ...(a.checklist as string[]).map((c) => `- ${c}`)].join("\n");
      },
    });
  }

  // 4. Closing time, from 19:00: cash-up and tomorrow's list, or a nudge if no sales were reported
  if (auth.closingCashup && mins >= 19 * 60 && !doneToday(snap, "closing_cashup")) {
    // Credit taken during the day doesn't count: the cash-up waits for the owner's end-of-day sales.
    const cashSalesToday = snap.sales.filter((s) => s.source !== "credit" && isSameDay(s.createdAt, snap.now)).length;
    const nudgedRecently = snap.agentEvents.some((e) => e.trigger === "closing_nudge" && isSameDay(e.createdAt, snap.now));
    if (cashSalesToday > 0) {
      tasks.push({
        trigger: "closing_cashup",
        label: TRIGGER_LABELS.closing_cashup,
        reasoning: `It's ${time}, closing time, and ${snap.shop.ownerName} has reported today's sales (${cashSalesToday} line${cashSalesToday === 1 ? "" : "s"}).`,
        grokTask: `It's ${time}, closing time. Send ${owner} today's cash-up (get_daily_summary) and what to buy tomorrow (get_restock_list).`,
        mock: async (call) => {
          const s = d(await call("get_daily_summary"));
          const list = d(await call("get_restock_list"));
          const buy = (list.items as { product: string; qty: number }[]).filter((i) => i.qty > 0);
          return [
            `**Closing time · cash-up for ${s.date}**`,
            `Sales: **${s.totalSales}** (${s.cashSales} cash, ${s.creditSales} on credit)`,
            `Gross profit: **${s.grossProfit}**`,
            `Cash in the till: **${s.cashInTill}**`,
            `Best sellers: ${(s.bestSellers as { product: string; qty: number }[]).map((b) => `${b.product} (${b.qty})`).join(", ")}`,
            buy.length ? `\n**For tomorrow, buy:** ${buy.map((b) => `${b.qty} ${b.product}`).join(", ")} (about ${list.total})` : "",
            `_${s.note}_`,
          ]
            .filter(Boolean)
            .join("\n");
        },
      });
    } else if (!nudgedRecently) {
      tasks.push({
        trigger: "closing_nudge",
        label: TRIGGER_LABELS.closing_nudge,
        reasoning: `It's ${time}, closing time, but ${snap.shop.ownerName} hasn't reported today's sales yet, so the cash-up can't be done.`,
        grokTask: `It's ${time}, closing time, and no sales are recorded today. Ask ${owner} to send today's sales (e.g. "today: bread 6, milk 4").`,
        mock: async () => `It's closing time, ${owner}. You haven't told me today's sales yet. Send them like **"today: bread 6, milk 4"** or **"bread 3 left"** and I'll do the cash-up.`,
      });
    }
  }

  return tasks;
}

/** Which checks are due right now (just the names, so a workflow step can return it). */
export async function dueTriggers(store: ShopStore): Promise<{ triggers: TriggerId[]; shopTime: string }> {
  const snap = await store.load();
  return { triggers: dueTasks(snap).map((t) => t.trigger), shopTime: clockTime(snap.now) };
}

/**
 * Runs one check if it's still due: claims it (so it can't run twice), lets the agent act,
 * logs the decision and saves the message. Returns null if there was nothing to do.
 */
export async function runAutopilotTask(store: ShopStore, agent: Agent, trigger: TriggerId): Promise<{ event: AgentEvent; message: ChatMessage } | null> {
  const snap = await store.load();
  const task = dueTasks(snap).find((t) => t.trigger === trigger);
  if (!task) return null;
  // Claim the check first (records only the request id), so two runs at once can't both send it.
  const { duplicate } = await store.apply(emptyChanges(), `auto:${task.trigger}:${dayKey(snap.now)}`);
  if (duplicate) return null;
  const event: AgentEvent = { id: crypto.randomUUID(), trigger: task.trigger, reasoning: task.reasoning, actions: [], createdAt: snap.now };

  const trace: TraceStep[] = [];
  let text: string;
  if (agent.name === "grok") {
    const r = await agent.respond(`[AUTOPILOT, not a message from the owner] ${task.grokTask}`, { store, requestId: `auto:${event.id}` });
    trace.push(...r.trace);
    text = r.reply;
  } else {
    let n = 0;
    text = await task.mock(async (tool, input = {}) => {
      const r = await runTool(store, tool, input, `auto:${event.id}:${n++}`);
      trace.push({ name: tool, ok: r.ok });
      return r;
    });
  }
  event.actions = trace.map((t) => t.name);
  const save = emptyChanges();
  save.agentEvents.push(event);
  await store.apply(save);
  const message: ChatMessage = { id: crypto.randomUUID(), from: "agent", text, trace, proactive: true, createdAt: snap.now };
  await store.addMessages([message]);
  return { event, message };
}

/** Runs every check that's due, one after another. Used without the workflow engine and in tests. */
export async function runAutopilot(store: ShopStore, agent: Agent): Promise<{ events: AgentEvent[]; messages: ChatMessage[] }> {
  const { triggers } = await dueTriggers(store);
  const events: AgentEvent[] = [];
  const messages: ChatMessage[] = [];
  for (const trigger of triggers) {
    try {
      const r = await runAutopilotTask(store, agent, trigger);
      if (r) {
        events.push(r.event);
        messages.push(r.message);
      }
    } catch (e) {
      console.error("autopilot task failed", trigger, e);
    }
  }
  return { events, messages };
}
