import { z } from "zod";

/** Input schemas for every shop action. Used to validate API calls and to describe the tools to Grok. */

const product = z.string().trim().min(1).describe("Product name or id, e.g. 'bread', 'milk', 'cooking oil'");
const customer = z.string().trim().min(1).max(60).describe("Customer name as the owner says it, e.g. 'Sipho'");
const qty = z.number().int().positive().max(1000);

export const schemas = {
  get_products: z.object({}),
  get_inventory: z.object({}),
  record_sales: z.object({
    items: z.array(z.object({ product, qty: qty.describe("Units sold") })).min(1).max(20),
  }),
  record_stock_count: z.object({
    items: z
      .array(z.object({ product, remaining: z.number().int().min(0).max(10000).describe("Units left on the shelf") }))
      .min(1)
      .max(20),
  }),
  receive_stock: z.object({
    items: z.array(z.object({ product, qty: qty.describe("Units delivered") })).min(1).max(20),
  }),
  get_low_stock: z.object({}),
  get_restock_list: z.object({
    budgetRand: z.number().positive().max(100000).optional().describe("Owner's budget for the wholesaler, in rand"),
  }),
  record_credit: z.object({
    customer,
    items: z.array(z.object({ product, qty: qty.describe("Units taken on credit") })).min(1).max(20),
  }),
  record_credit_payment: z.object({
    customer,
    amountRand: z.number().positive().max(100000).describe("Amount paid back, in rand"),
  }),
  get_credit_book: z.object({}),
  draft_credit_reminder: z.object({ customer }),
  approve_credit_reminder: z.object({
    customer,
    reminderId: z.string().uuid().optional().describe("The id of the saved reminder the owner reviewed. Refresh and review again if it has changed."),
  }),
  get_daily_summary: z.object({}),
  get_power_schedule: z.object({}),
  create_power_alert: z.object({}),
} as const;

export type ToolName = keyof typeof schemas;
export type ToolInput<N extends ToolName> = z.infer<(typeof schemas)[N]>;
