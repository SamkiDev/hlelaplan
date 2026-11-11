import { z } from "zod";
import * as A from "./actions";
import { schemas, type ToolName } from "./schemas";
import type { ActionResult, ShopStore, Snapshot } from "./types";

/**
 * The tool registry: every shop action Grok (or the mock agent) can call,
 * with a plain-language description for the model.
 */
type Runner = (snap: Snapshot, input: never) => ActionResult;

interface ToolDef {
  description: string;
  writes: boolean;
  run: Runner;
}

export const TOOLS: Record<ToolName, ToolDef> = {
  get_products: { writes: false, run: A.getProducts, description: "List the shop's products with selling price, cost price, stock and minimum stock level." },
  get_inventory: { writes: false, run: A.getInventory, description: "How many of each product are in stock right now." },
  record_sales: { writes: true, run: A.recordSales as Runner, description: "Record cash sales: one sale or the owner's end-of-day batch (e.g. 'today: bread 6, milk 4'). Reduces stock. Fails if there isn't enough stock." },
  record_stock_count: { writes: true, run: A.recordStockCount as Runner, description: "The owner says how many of a product are LEFT (e.g. 'bread 3 left'). Works out how many were sold since the last record and records those sales." },
  receive_stock: { writes: true, run: A.receiveStock as Runner, description: "Record a delivery from the wholesaler or supplier. Increases stock." },
  get_low_stock: { writes: false, run: A.getLowStock, description: "Products at or below their minimum stock level." },
  get_restock_list: { writes: false, run: A.getRestockList as Runner, description: "Suggested wholesaler shopping list based on the last 7 days of sales and current stock. Optionally fits a budget in rand, fast sellers first." },
  record_credit: { writes: true, run: A.recordCredit as Runner, description: "A customer takes goods on credit (on the book). Reduces stock and adds the amount to what they owe. Creates the customer if new." },
  record_credit_payment: { writes: true, run: A.recordCreditPayment as Runner, description: "A customer pays back some or all of what they owe. Fails if the amount is more than they owe." },
  get_credit_book: { writes: false, run: A.getCreditBook, description: "Who owes the shop money, how much, since when, and who is overdue (7+ days)." },
  draft_credit_reminder: { writes: true, run: A.draftCreditReminder as Runner, description: "Draft a polite payment reminder for a customer. It is NOT sent. Show it to the owner and ask for approval." },
  approve_credit_reminder: { writes: true, run: A.approveCreditReminder as Runner, description: "Mark the latest reminder draft for a customer as approved. Only call this after the owner clearly says yes." },
  get_daily_summary: { writes: false, run: A.getDailySummary, description: "Today's cash-up: total sales (cash and credit), cost of stock sold, gross profit, cash in the till, best sellers, low stock." },
  get_power_schedule: { writes: false, run: A.getPowerSchedule, description: "The next electricity interruption for the shop's area. Currently a SIMULATED schedule; always say so." },
  create_power_alert: { writes: true, run: A.createPowerAlert, description: "Save a power-interruption alert with a preparation checklist for the owner (simulated schedule)." },
};

export const TOOL_NAMES = Object.keys(TOOLS) as ToolName[];

export function isToolName(name: string): name is ToolName {
  return name in TOOLS;
}

/** OpenAI-compatible function definitions (the format xAI's API uses for tool calling). */
export function toolDefinitions() {
  return TOOL_NAMES.map((name) => {
    const { $schema: _ignored, ...parameters } = z.toJSONSchema(schemas[name]) as Record<string, unknown>;
    return { type: "function" as const, function: { name, description: TOOLS[name].description, parameters } };
  });
}

function friendlyZodError(err: z.ZodError): string {
  const first = err.issues[0];
  const where = first?.path.length ? ` (${first.path.join(".")})` : "";
  return `That request is missing something or has a wrong value${where}: ${first?.message ?? "invalid input"}.`;
}

/** Validate input, run the action on fresh data, and save any changes atomically. */
export async function runTool(store: ShopStore, name: string, rawInput: unknown, requestId?: string): Promise<ActionResult> {
  if (!isToolName(name)) return { ok: false, error: `Unknown action "${name}".` };
  const parsed = schemas[name].safeParse(rawInput ?? {});
  if (!parsed.success) return { ok: false, error: friendlyZodError(parsed.error) };
  const snap = await store.load();
  const result = TOOLS[name].run(snap, parsed.data as never);
  if (!result.ok || !result.changes) return result;
  try {
    const { duplicate } = await store.apply(result.changes, requestId);
    if (duplicate) return { ok: true, data: { duplicate: true, note: "Already recorded earlier. Nothing changed." } };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/stock/i.test(msg)) return { ok: false, error: "Stock changed while I was saving, so nothing was recorded. Please try again." };
    return { ok: false, error: "I couldn't save that just now, so nothing was recorded. Please try again." };
  }
  const { changes: _c, ...rest } = result;
  return rest;
}
