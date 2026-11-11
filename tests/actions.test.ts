import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "@/lib/shop/memory-store";
import { runTool, toolDefinitions } from "@/lib/shop/tools";
import type { ShopStore } from "@/lib/shop/types";

const CLOCK = () => new Date("2026-11-11T14:00:00Z"); // 16:00 in Johannesburg
let store: ShopStore;

const stockOf = async (slug: string) => (await store.load()).products.find((p) => p.slug === slug)!.stock;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const data = (r: { ok: boolean }) => (r as any).data;

beforeEach(() => {
  store = new MemoryStore(CLOCK);
});

describe("sales", () => {
  it("records an end-of-day batch and reduces stock", async () => {
    const r = await runTool(store, "record_sales", { items: [{ product: "bread", qty: 6 }, { product: "milk", qty: 6 }, { product: "cooldrink", qty: 10 }] });
    expect(r.ok).toBe(true);
    expect(data(r).total).toBe("R378");
    expect(await stockOf("bread")).toBe(4);
    expect(await stockOf("cooldrink")).toBe(14);
  });

  it("refuses to oversell and changes nothing", async () => {
    const r = await runTool(store, "record_sales", { items: [{ product: "bread", qty: 2 }, { product: "cooking oil", qty: 5 }] });
    expect(r.ok).toBe(false);
    expect(await stockOf("bread")).toBe(10);
    expect(await stockOf("cooking-oil")).toBe(3);
  });

  it("rejects unknown products with the product list", async () => {
    const r = await runTool(store, "record_sales", { items: [{ product: "airtime", qty: 1 }] });
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.error).toMatch(/bread/);
  });

  it("rejects invalid input", async () => {
    const r = await runTool(store, "record_sales", { items: [{ product: "bread", qty: -2 }] });
    expect(r.ok).toBe(false);
  });

  it("does not double-record a retried request", async () => {
    await runTool(store, "record_sales", { items: [{ product: "bread", qty: 2 }] }, "msg-1:0");
    const again = await runTool(store, "record_sales", { items: [{ product: "bread", qty: 2 }] }, "msg-1:0");
    expect(data(again).duplicate).toBe(true);
    expect(await stockOf("bread")).toBe(8);
  });

  it("works out sales from a stock count", async () => {
    const r = await runTool(store, "record_stock_count", { items: [{ product: "bread", remaining: 3 }] });
    expect(data(r).sold).toBe("7 bread");
    expect(await stockOf("bread")).toBe(3);
  });

  it("rejects a count higher than the records", async () => {
    const r = await runTool(store, "record_stock_count", { items: [{ product: "bread", remaining: 30 }] });
    expect(r.ok).toBe(false);
  });

  it("adds deliveries to stock", async () => {
    await runTool(store, "receive_stock", { items: [{ product: "cooking oil", qty: 6 }] });
    expect(await stockOf("cooking-oil")).toBe(9);
  });
});

describe("credit book", () => {
  it("records credit, reduces stock and increases what the customer owes", async () => {
    const r = await runTool(store, "record_credit", { customer: "sipho", items: [{ product: "bread", qty: 2 }] });
    expect(data(r)).toMatchObject({ customer: "Sipho", amount: "R36", balance: "R90", newCustomer: false });
    expect(await stockOf("bread")).toBe(8);
  });

  it("creates a new customer when needed", async () => {
    const r = await runTool(store, "record_credit", { customer: "Thabo", items: [{ product: "milk", qty: 1 }] });
    expect(data(r)).toMatchObject({ customer: "Thabo", newCustomer: true, balance: "R20" });
  });

  it("records a payment and refuses overpaying", async () => {
    const over = await runTool(store, "record_credit_payment", { customer: "Lerato", amountRand: 500 });
    expect(over.ok).toBe(false);
    const ok = await runTool(store, "record_credit_payment", { customer: "Lerato", amountRand: 50 });
    expect(data(ok).balance).toBe("R66");
  });

  it("lists who owes money with overdue customers first", async () => {
    const r = await runTool(store, "get_credit_book", {});
    const d = data(r);
    expect(d.total).toBe("R215"); // 54 + 116 + 45
    expect(d.customers[0]).toMatchObject({ name: "Sipho", overdue: true });
    expect(d.customers.find((c: { name: string }) => c.name === "Lerato").overdue).toBe(false);
    expect(d.customers.find((c: { name: string }) => c.name === "Mam' Dlamini").overdue).toBe(true);
  });

  it("needs a draft before a reminder can be approved", async () => {
    const early = await runTool(store, "approve_credit_reminder", { customer: "Sipho" });
    expect(early.ok).toBe(false);
    const draft = await runTool(store, "draft_credit_reminder", { customer: "Sipho" });
    expect(data(draft).text).toMatch(/R54/);
    const ok = await runTool(store, "approve_credit_reminder", { customer: "Sipho" });
    expect(data(ok).status).toBe("approved");
  });
});

describe("cash-up and shopping list", () => {
  it("calculates the cash-up correctly (gross, not net)", async () => {
    await runTool(store, "record_credit", { customer: "Sipho", items: [{ product: "bread", qty: 2 }] });
    await runTool(store, "record_sales", { items: [{ product: "bread", qty: 6 }, { product: "milk", qty: 6 }, { product: "cooldrink", qty: 10 }] });
    await runTool(store, "record_credit_payment", { customer: "Lerato", amountRand: 50 });
    const d = data(await runTool(store, "get_daily_summary", {}));
    expect(d.totalSales).toBe("R414");
    expect(d.cashSales).toBe("R378");
    expect(d.creditSales).toBe("R36");
    expect(d.costOfSales).toBe("R308");
    expect(d.grossProfit).toBe("R106");
    expect(d.cashInTill).toBe("R428");
    expect(d.note).toMatch(/before rent/);
  });

  it("ignores past days in the cash-up", async () => {
    const d = data(await runTool(store, "get_daily_summary", {}));
    expect(d.transactions).toBe(0);
  });

  it("builds a shopping list within budget, fast sellers first", async () => {
    await runTool(store, "record_credit", { customer: "Sipho", items: [{ product: "bread", qty: 2 }] });
    await runTool(store, "record_sales", { items: [{ product: "bread", qty: 6 }, { product: "milk", qty: 6 }, { product: "cooldrink", qty: 10 }] });
    const d = data(await runTool(store, "get_restock_list", { budgetRand: 600 }));
    expect(d.items[0].product).toBe("Bread");
    expect(d.items[0].qty).toBe(21);
    expect(d.totalCents).toBeLessThanOrEqual(60000);
    expect(d.total).toBe("R454");
    expect(d.leftOver).toBe("R146");
  });

  it("cuts the list when the budget is small", async () => {
    const d = data(await runTool(store, "get_restock_list", { budgetRand: 100 }));
    expect(d.totalCents).toBeLessThanOrEqual(10000);
    expect(d.items.some((i: { cutToFitBudget: boolean }) => i.cutToFitBudget)).toBe(true);
  });
});

describe("power and tools", () => {
  it("labels the power schedule as simulated", async () => {
    const d = data(await runTool(store, "get_power_schedule", {}));
    expect(d.simulated).toBe(true);
    expect(d.start).toBe("18:00");
  });

  it("describes every tool for Grok with a JSON schema", () => {
    const defs = toolDefinitions();
    expect(defs).toHaveLength(15);
    const rs = defs.find((d) => d.function.name === "record_sales")!;
    expect(rs.function.parameters).toMatchObject({ type: "object", required: ["items"] });
  });
});
