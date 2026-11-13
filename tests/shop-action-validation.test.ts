import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { previewRand, previewShopEffect, readRecordedRand, validatePaymentAmount, validateShopLines } from "@/components/shop-action-validation";
import { StockActions, CreditActions } from "@/components/shop-actions";
import { schemas } from "@/lib/shop/schemas";
import { MemoryStore } from "@/lib/shop/memory-store";
import { dashboardData } from "@/lib/shop/dashboard";
import { runTool } from "@/lib/shop/tools";

describe("shop form quantities", () => {
  it("preserves a zero remaining count as supported by the existing action schema", () => {
    const result = validateShopLines([{ product: "bread", qty: "0" }], "remaining");
    expect(result).toEqual({ ok: true, items: [{ product: "bread", remaining: 0 }] });
    if (result.ok) expect(schemas.record_stock_count.safeParse({ items: result.items }).success).toBe(true);
  });

  it("distinguishes an empty count from zero", () => {
    const result = validateShopLines([{ product: "bread", qty: " " }], "remaining");
    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.error).toContain("how many are left for item 1");
  });

  it("rejects the full batch when a later line is incomplete instead of dropping it", () => {
    const result = validateShopLines([{ product: "bread", qty: "2" }, { product: "milk", qty: "" }], "qty");
    expect(result).toEqual({ ok: false, error: "Enter a quantity for item 2." });
    expect("items" in result).toBe(false);
  });

  it("rejects zero sale quantities, fractional units and out-of-range inputs", () => {
    for (const qty of ["0", "-1", "1.5", "1001", "not a number"]) {
      expect(validateShopLines([{ product: "bread", qty }], "qty").ok).toBe(false);
    }
    for (const qty of ["-1", "1.5", "10001"]) {
      expect(validateShopLines([{ product: "bread", qty }], "remaining").ok).toBe(false);
    }
  });

  it("preserves every valid row and accepts the existing schema boundaries", () => {
    const result = validateShopLines([{ product: "bread", qty: "2" }, { product: "milk", qty: "1000" }], "qty");
    expect(result).toEqual({ ok: true, items: [{ product: "bread", qty: 2 }, { product: "milk", qty: 1000 }] });
    if (result.ok) {
      expect(schemas.record_sales.safeParse({ items: result.items }).success).toBe(true);
      expect(schemas.receive_stock.safeParse({ items: result.items }).success).toBe(true);
      expect(schemas.record_credit.safeParse({ customer: "Sipho", items: result.items }).success).toBe(true);
    }
    expect(validateShopLines([{ product: "bread", qty: "10000" }], "remaining").ok).toBe(true);
  });

  it("requires a product and respects the existing batch size", () => {
    expect(validateShopLines([{ product: "", qty: "2" }], "qty").ok).toBe(false);
    expect(validateShopLines([], "qty").ok).toBe(false);
    expect(validateShopLines(Array.from({ length: 21 }, () => ({ product: "bread", qty: "1" })), "qty").ok).toBe(false);
  });
});

describe("payment input", () => {
  it("keeps exact cent amounts and the existing maximum", () => {
    for (const entered of ["0.01", "20", "1.10", "100000"]) {
      const result = validatePaymentAmount(entered);
      expect(result).toEqual({ ok: true, amountRand: Number(entered) });
      if (result.ok) expect(schemas.record_credit_payment.safeParse({ customer: "Sipho", amountRand: result.amountRand }).success).toBe(true);
    }
  });

  it("rejects blank, invalid, negative and fractional-cent amounts before submission", () => {
    for (const entered of ["", " ", "0", "-1", "0.001", "Infinity", "abc", "100000.01"]) {
      expect(validatePaymentAmount(entered).ok).toBe(false);
    }
  });
});

describe("shop form structure", () => {
  const data = { products: [{ id: "bread", name: "Bread", stock: 10 }], creditBook: { rows: [{ name: "Sipho", balance: "R54" }] } };

  it("links stock tabs to their active panel and keeps one tab in the tab order", () => {
    const html = renderToStaticMarkup(createElement(StockActions, { data, onChanged: () => {} }));
    expect((html.match(/role="tab"/g) ?? [])).toHaveLength(3);
    expect((html.match(/tabindex="0"/g) ?? [])).toHaveLength(1);
    expect((html.match(/tabindex="-1"/g) ?? [])).toHaveLength(2);
    const panel = html.match(/role="tabpanel" id="([^"]+)" aria-labelledby="([^"]+)"/);
    expect(panel).not.toBeNull();
    expect(html).toContain(`aria-controls="${panel![1]}"`);
    expect(html).toContain(`id="${panel![2]}"`);
  });

  it("renders persistent product, quantity and customer labels", () => {
    const html = renderToStaticMarkup(createElement(CreditActions, { data, onChanged: () => {} }));
    expect(html).toContain("<span>Product</span>");
    expect(html).toContain("<span>Quantity</span>");
    expect(html).toMatch(/<label[^>]+>Customer name<\/label>/);
    expect(html).toMatch(/<label[^>]+>Customer to remind<\/label>/);
  });
});

describe("effect previews against current shop behavior", () => {
  const freshStore = () => new MemoryStore(() => new Date("2026-11-13T05:00:00Z"));

  it("predicts the current cash-sale stock and receipt changes", async () => {
    const store = freshStore();
    const products = dashboardData(await store.load()).products;
    const preview = previewShopEffect([{ product: "Bread", qty: "2" }], products, "sale")!;
    expect(preview).toMatchObject({ salesCents: 3600, cashCents: 3600, customerDebtCents: 0, issue: null });
    expect(preview.rows).toEqual([{ product: "Bread", quantity: 2, stockAfter: 8, priceCents: 1800 }]);
    await runTool(store, "record_sales", { items: [{ product: "Bread", qty: 2 }] });
    const result = dashboardData(await store.load());
    expect(result.products.find(p => p.name === "Bread")!.stock).toBe(preview.rows[0].stockAfter);
    expect(result.summary).toMatchObject({ totalSalesCents: preview.salesCents, cashInTillCents: preview.cashCents });
  });

  it("keeps credit sales separate from cash received", async () => {
    const store = freshStore();
    const preview = previewShopEffect([{ product: "Bread", qty: "3" }], dashboardData(await store.load()).products, "credit")!;
    expect(preview).toMatchObject({ salesCents: 5400, cashCents: 0, customerDebtCents: 5400 });
    await runTool(store, "record_credit", { customer: "Thabo", items: [{ product: "Bread", qty: 3 }] });
    const result = dashboardData(await store.load());
    expect(result.summary).toMatchObject({ totalSalesCents: preview.salesCents, cashInTillCents: preview.cashCents });
    expect(readRecordedRand(result.creditBook.rows.find(r => r.name === "Thabo")!.balance)).toBe(preview.customerDebtCents);
  });

  it("discloses that a zero remaining count records all missing units as cash sales", async () => {
    const store = freshStore();
    const preview = previewShopEffect([{ product: "Bread", qty: "0" }], dashboardData(await store.load()).products, "count")!;
    expect(preview.rows[0].stockAfter).toBe(0);
    expect(preview).toMatchObject({ salesCents: 18000, cashCents: 18000 });
    await runTool(store, "record_stock_count", { items: [{ product: "Bread", remaining: 0 }] });
    const result = dashboardData(await store.load());
    expect(result.summary).toMatchObject({ totalSalesCents: preview.salesCents, cashInTillCents: preview.cashCents });
    expect(result.products.find(p => p.name === "Bread")!.stock).toBe(0);
  });

  it("shows a stock receipt without inventing a supplier payment", async () => {
    const store = freshStore();
    const preview = previewShopEffect([{ product: "Bread", qty: "2" }], dashboardData(await store.load()).products, "delivery")!;
    expect(preview.rows[0].stockAfter).toBe(12);
    expect(preview).toMatchObject({ salesCents: 0, cashCents: 0, customerDebtCents: 0 });
    await runTool(store, "receive_stock", { items: [{ product: "Bread", qty: 2 }] });
    const after = await store.load();
    expect(after.payments).toHaveLength(0);
    expect(after.products.find(p => p.name === "Bread")!.stock).toBe(12);
  });

  it("distinguishes unavailable amounts from known zero and never guesses a price", () => {
    const preview = previewShopEffect([{ product: "Bread", qty: "2" }], [{ name: "Bread", stock: 10 }], "sale")!;
    expect(preview.rows[0].stockAfter).toBe(8);
    expect(preview.salesCents).toBeNull();
    expect(preview.cashCents).toBeNull();
    expect(preview.issue).toContain("selling price is not available");
    expect(previewRand(preview.salesCents)).toBe("Not available");
    expect(previewRand(0)).toBe("R0.00");
    expect(previewRand(125000)).toBe("R1 250.00");
    for (const label of ["", "unknown", "RNaN", "R1,50", undefined]) expect(readRecordedRand(label)).toBeNull();
  });

  it("does not claim an effect for unavailable stock, overselling or duplicate counts", () => {
    const products = [{ name: "Bread", stock: 10, sell: "R18" }];
    expect(previewShopEffect([{ product: "Bread", qty: "" }], products, "sale")).toBeNull();
    const oversized = previewShopEffect([{ product: "Bread", qty: "11" }], products, "sale")!;
    expect(oversized.rows[0].stockAfter).toBeNull();
    expect(oversized.salesCents).toBeNull();
    expect(oversized.issue).toContain("above the recorded stock");
    const absent = previewShopEffect([{ product: "Bread", qty: "1" }], [{ name: "Bread", sell: "R18" }], "sale")!;
    expect(absent.rows[0].stockAfter).toBeNull();
    const duplicate = previewShopEffect([{ product: "Bread", qty: "3" }, { product: "Bread", qty: "3" }], products, "count")!;
    expect(duplicate.salesCents).toBeNull();
    expect(duplicate.issue).toContain("Count each product once");
  });
});
