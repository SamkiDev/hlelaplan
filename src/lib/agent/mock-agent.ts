import { runTool } from "@/lib/shop/tools";
import type { ActionResult } from "@/lib/shop/types";
import type { Agent, AgentContext, AgentReply, TraceStep } from "./types";

/**
 * A rule-based stand-in for Grok, used to test the workflows before we have Grok access.
 * It only understands simple patterns. Grok replaces it at the event (AGENT=grok).
 *
 * The isiZulu, Sepedi and Tshivenda words below are a starter list and must be checked
 * by fluent speakers on the team.
 */

const PRODUCT_WORDS: Record<string, string[]> = {
  bread: ["bread", "breads", "loaf", "loaves", "izinkwa", "isinkwa", "amabread", "ibread", "borotho", "vhurotho"],
  milk: ["milk", "ubisi", "amamilk", "maswi", "mafhi"],
  "cooking oil": ["cooking oil", "oil", "amafutha", "makhura", "mapfura"],
  sugar: ["sugar", "ushukela", "swikiri", "sukiri", "swigiri"],
  cooldrink: ["cooldrinks", "cooldrink", "cool drink", "colddrink", "cold drink", "coke", "fanta"],
};

const EN_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const LOCAL_NUMBERS: [RegExp, number][] = [
  [/mbili|\bbili\b|amabili|\bbedi\b|babedi|\bpedi\b/, 2],
  [/thathu|\btharo\b|\braru\b/, 3],
  [/hlanu|\bhlano\b|\bthanu\b/, 5],
  [/\bezine\b|\bamane\b|\bnne\b|\bina\b/, 4],
  [/\b(eyodwa|olulodwa|linye|lunye|kunye|sinye|tee|thihi)\b/, 1],
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function findProductWord(seg: string): string | null {
  for (const [product, words] of Object.entries(PRODUCT_WORDS)) {
    for (const w of words) if (new RegExp(`\\b${escapeRe(w)}\\b`).test(seg)) return product;
  }
  return null;
}

export function findQty(seg: string): number | null {
  const d = seg.match(/\b(\d{1,4})\b/);
  if (d) return Number(d[1]);
  for (const [w, n] of Object.entries(EN_NUMBERS)) if (new RegExp(`\\b${w}\\b`).test(seg)) return n;
  for (const [re, n] of LOCAL_NUMBERS) if (re.test(seg)) return n;
  return null;
}

export function parseItems(text: string): { product: string; qty: number | null }[] {
  const out: { product: string; qty: number | null }[] = [];
  text
    .toLowerCase()
    .replace(/\b(today|namuhla|lehono|namusi)\b:?/g, " ")
    .split(/,|;|\+|\band\b|\bna\b|\bne\b|\ble\b/)
    .forEach((seg) => {
      const product = findProductWord(seg);
      if (!product) return;
      const qty = findQty(seg);
      const existing = out.find((o) => o.product === product);
      if (existing && qty) existing.qty = (existing.qty ?? 0) + qty;
      else if (!existing) out.push({ product, qty });
    });
  return out;
}

type Lang = "en" | "zu" | "nso" | "ve";
export function detectLanguage(t: string): Lang {
  if (/\b(vhurotho|mafhi|tshikolodo|ndo|rengisa|namusi|mapfura|swigiri)\b/.test(t)) return "ve";
  if (/\b(borotho|maswi|sekoloto|rekišitše|rekisitse|tšere|lehono|makhura|swikiri|nkolota)\b/.test(t)) return "nso";
  if (/\b(ngi\w*|u\w*the|ubani|ngenzele|izinkwa|yebo|kusele|ngesikweletu|sawubona|ubisi)\b/.test(t)) return "zu";
  return "en";
}
const OK_WORD: Record<Lang, string> = { en: "Done.", zu: "Kulungile!", nso: "Go lokile!", ve: "Zwo luga!" };

const KNOWN_NAME = /^([A-Z][\w']+(?:\s[A-Z][\w']+)?)/;

interface Data {
  [k: string]: unknown;
}

export class MockAgent implements Agent {
  readonly name = "mock" as const;

  async respond(message: string, ctx: AgentContext): Promise<AgentReply> {
    const trace: TraceStep[] = [];
    let n = 0;
    const call = async (tool: string, input: unknown = {}): Promise<ActionResult> => {
      const r = await runTool(ctx.store, tool, input, `${ctx.requestId}:${n++}`);
      trace.push({ name: tool, ok: r.ok });
      return r;
    };
    const reply = await this.route(message, call, ctx, trace);
    return { reply, trace, agent: "mock" };
  }

  private async route(raw: string, call: (tool: string, input?: unknown) => Promise<ActionResult>, ctx: AgentContext, trace: TraceStep[]): Promise<string> {
    const t = raw.trim().toLowerCase();
    const ok = OK_WORD[detectLanguage(t)];
    const fail = (r: ActionResult) => `**I didn't change anything.** ${r.ok ? "" : r.error}`;
    const lowNote = (low: unknown) => {
      const list = (low as { product: string; stock: number; minStock: number }[]) ?? [];
      return list.length ? `\n\n**Low stock**\n${list.map((l) => `- ${l.product}: ${l.stock} left (minimum ${l.minStock})`).join("\n")}` : "";
    };
    const snap = await ctx.store.load();
    const customerIn = (text: string) =>
      snap.customers.find((c) => text.includes(c.name.toLowerCase()) || text.includes(c.name.toLowerCase().split(" ").pop()!));

    // Owner approves a drafted reminder
    const pendingDraft = snap.reminders.filter((r) => r.status === "draft").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (pendingDraft && /^(yes|yebo|ee|ok|send|approve)\b/.test(t)) {
      const who = snap.customers.find((c) => c.id === pendingDraft.customerId)!;
      const r = await call("approve_credit_reminder", { customer: who.name });
      trace.push({ name: "owner approved", ok: true, human: true });
      return r.ok ? `${ok} Reminder to **${who.name}** approved.\nSending on WhatsApp isn't switched on yet, so nothing was sent.` : fail(r);
    }

    // Customer pays back
    if (/\bpaid\b|khokh|bhadal|lefile|badela/.test(t)) {
      const c = customerIn(t);
      const amt = (t.match(/r\s?(\d+(?:[.,]\d{1,2})?)/) ?? t.match(/(\d+(?:[.,]\d{1,2})?)/))?.[1];
      if (!c) return `Who paid? The book has: ${snap.customers.map((x) => x.name).join(", ")}.`;
      if (!amt) return `How much did ${c.name} pay?`;
      const r = await call("record_credit_payment", { customer: c.name, amountRand: Number(amt.replace(",", ".")) });
      const d = r.ok ? (r.data as Data) : {};
      if (!r.ok) return fail(r);
      return d.balance === "R0" ? `${ok} ${c.name} paid ${d.paid}. Their book is cleared.` : `${ok} ${c.name} paid ${d.paid}. They now owe **${d.balance}**.`;
    }

    // Who owes me?
    if (/owe|kweleta|credit book|ibhuku|nkolota|kolotago/.test(t)) {
      const r = await call("get_credit_book");
      if (!r.ok) return fail(r);
      const d = r.data as { total: string; customers: { name: string; balance: string; since: string; overdue: boolean }[] };
      if (!d.customers.length) return "Nobody owes you anything right now.";
      let out = `People owe you **${d.total}**:\n${d.customers.map((c) => `- **${c.name}**: ${c.balance}${c.overdue ? ` · overdue since ${c.since}` : ""}`).join("\n")}`;
      const top = d.customers.find((c) => c.overdue);
      if (top) {
        const dr = await call("draft_credit_reminder", { customer: top.name });
        if (dr.ok) {
          out += `\n\n${top.name} is the most overdue. Here's a reminder you can send:\n> ${(dr.data as Data).text}\n\nReply **"Yebo, send it"** to approve. I won't send anything without your OK.`;
        }
      }
      return out;
    }

    // Goods taken on credit
    if (/sikweletu|sekoloto|tshikolodo|on credit|\bcredit\b|on (the )?book|\btook\b|uthathe|tšere/.test(t)) {
      const c = customerIn(t);
      const name = c?.name ?? raw.trim().match(KNOWN_NAME)?.[1] ?? null;
      const items = parseItems(t);
      if (!name) return "Who took it on credit?";
      if (!items.length) return `What did ${name} take?`;
      const missing = items.filter((i) => i.qty === null);
      if (missing.length) return `How many ${missing.map((m) => m.product).join(" and ")} did ${name} take?`;
      const r = await call("record_credit", { customer: name, items });
      if (!r.ok) return fail(r);
      const d = r.data as Data;
      return `${ok} Wrote **${d.amount}** in the book for ${d.customer}${d.newCustomer ? " (new customer)" : ""}. They now owe **${d.balance}**.${lowNote(d.lowStock)}`;
    }

    // Wholesaler shopping list
    if (/\bbuy\b|thenga|reka\b|wholesal|shopping|restock|\border\b/.test(t)) {
      const budget = (t.match(/r\s?(\d+)/) ?? t.match(/(\d+)\s?rand/))?.[1];
      const r = await call("get_restock_list", budget ? { budgetRand: Number(budget) } : {});
      if (!r.ok) return fail(r);
      const d = r.data as { items: { product: string; qty: number; cost: string; cutToFitBudget: boolean }[]; total: string; budget: string | null; leftOver: string | null };
      const buy = d.items.filter((i) => i.qty > 0);
      if (!buy.length) return "Your stock looks fine for the next two days. No need to buy anything.";
      const skipped = d.items.filter((i) => i.qty === 0).map((i) => i.product);
      return `Based on the last 7 days, buy this for the next two days:\n${buy.map((i) => `- ${i.qty} × ${i.product} = ${i.cost}${i.cutToFitBudget ? " (cut to fit budget)" : ""}`).join("\n")}\n\nTotal **${d.total}**${d.budget ? `, leaving ${d.leftOver} of your ${d.budget}` : ""}.${skipped.length ? `\nSkipped to stay in budget: ${skipped.join(", ")}.` : ""}`;
    }

    // Cash-up
    if (/cash.?up|how did we do|sihambe kanjani|summary|kheše|kheshe/.test(t)) {
      const r = await call("get_daily_summary");
      if (!r.ok) return fail(r);
      const d = r.data as Data & { bestSellers: { product: string; qty: number }[]; lowStock: { product: string }[] };
      if (!d.transactions) return 'No sales recorded today yet. Tell me what you sold, e.g. "today: bread 6, milk 4".';
      return [
        `**Cash-up · ${d.date}**`,
        `Sales: **${d.totalSales}** (${d.cashSales} cash, ${d.creditSales} on credit)`,
        `Cost of stock sold: ${d.costOfSales}`,
        `Gross profit: **${d.grossProfit}**`,
        `Cash in the till: **${d.cashInTill}**${(d.creditPaidBackCents as number) > 0 ? ` (includes ${d.creditPaidBack} credit paid back)` : ""}`,
        `Best sellers: ${d.bestSellers.map((b) => `${b.product} (${b.qty})`).join(", ")}`,
        d.lowStock.length ? `Restock: ${d.lowStock.map((l) => l.product).join(", ")}` : "",
        `_${d.note}_`,
      ]
        .filter(Boolean)
        .join("\n");
    }

    // Power
    if (/power|ugesi|mohlagase|mudagasi|outage|load/.test(t)) {
      const r = await call("get_power_schedule");
      if (!r.ok) return fail(r);
      const d = r.data as Data;
      return `Next interruption: **${d.start}–${d.end}** today (${d.kind}, ${d.area}).\n_${d.source}_`;
    }

    // Stock count: "bread 3 left"
    if (/\bleft\b|kusele|sisele|zisele|šetše|setse/.test(t)) {
      const items = parseItems(t);
      if (!items.length || items.some((i) => i.qty === null)) return 'Which item, and how many are left? e.g. "bread 3 left".';
      const r = await call("record_stock_count", { items: items.map((i) => ({ product: i.product, remaining: i.qty })) });
      if (!r.ok) return fail(r);
      const d = r.data as Data;
      return `${ok} ${d.sold === "nothing" ? "No change since the last record." : `That means you sold ${d.sold}. Recorded.`}${lowNote(d.lowStock)}`;
    }

    // Delivery
    if (/deliver|arrived|received|fikile|fihlile/.test(t)) {
      const items = parseItems(t);
      if (!items.length || items.some((i) => i.qty === null)) return 'What was delivered, and how many? e.g. "delivered: bread 20".';
      const r = await call("receive_stock", { items });
      return r.ok ? `${ok} Added ${(r.data as Data).received} to stock.` : fail(r);
    }

    // Stock question
    if (/stock|how many|amangaki|masheya|inventory/.test(t)) {
      const r = await call("get_inventory");
      if (!r.ok) return fail(r);
      const d = r.data as { name: string; stock: number; low: boolean }[];
      return `In stock now:\n${d.map((p) => `- ${p.name}: ${p.stock}${p.low ? " (low)" : ""}`).join("\n")}`;
    }

    // Sales: "today: bread 6, milk 4" / "sold 2 bread"
    const items = parseItems(t);
    if (items.length && /today|sold|dayise|thengis|rekiš|rekis|rengis|sales|\d/.test(t) || items.some((i) => i.qty !== null)) {
      const missing = items.filter((i) => i.qty === null);
      if (missing.length) return `How many ${missing.map((m) => m.product).join(" and ")}?`;
      const r = await call("record_sales", { items });
      if (!r.ok) return fail(r);
      const d = r.data as Data;
      return `${ok} Recorded ${d.recorded} = **${d.total}**.${lowNote(d.lowStock)}`;
    }

    return 'I can record sales, credit, deliveries and stock counts, do your cash-up, make a wholesaler list and show who owes you.\nTry "bread 3 left" or "Lerato paid R50".';
  }
}
