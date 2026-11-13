/** Form validation mirrors existing tool limits; it does not change shop rules. */
export interface ShopActionLine {
  product: string;
  qty: string;
}

type QuantityField = "qty" | "remaining";
type Item<F extends QuantityField> = { product: string } & Record<F, number>;
type Validated<F extends QuantityField> =
  | { ok: true; items: Item<F>[] }
  | { ok: false; error: string };

/** Reject an incomplete batch instead of silently submitting only its valid rows. */
export function validateShopLines<F extends QuantityField>(lines: ShopActionLine[], field: F): Validated<F> {
  if (!lines.length) return { ok: false, error: "Add at least one product." };
  if (lines.length > 20) return { ok: false, error: "Record up to 20 items at a time." };
  const items: Item<F>[] = [];
  for (const [index, line] of lines.entries()) {
    const product = line.product.trim();
    const entered = line.qty.trim();
    const item = index + 1;
    if (!product) return { ok: false, error: `Choose a product for item ${item}.` };
    if (!entered) return { ok: false, error: `Enter ${field === "remaining" ? "how many are left" : "a quantity"} for item ${item}.` };
    const quantity = Number(entered);
    if (!Number.isFinite(quantity) || !Number.isInteger(quantity)) {
      return { ok: false, error: `Enter a whole number for item ${item}.` };
    }
    const min = field === "remaining" ? 0 : 1;
    const max = field === "remaining" ? 10000 : 1000;
    if (quantity < min || quantity > max) {
      return { ok: false, error: `Enter ${min} to ${max.toLocaleString("en-ZA")} ${field === "remaining" ? "remaining units" : "units"} for item ${item}.` };
    }
    items.push({ product, [field]: quantity } as Item<F>);
  }
  return { ok: true, items };
}

/** Preserve the form's existing cent precision and the tool's amount limit. */
export function validatePaymentAmount(entered: string): { ok: true; amountRand: number } | { ok: false; error: string } {
  const amountRand = Number(entered.trim());
  if (!entered.trim() || !Number.isFinite(amountRand) || amountRand <= 0) {
    return { ok: false, error: "Type an amount bigger than zero." };
  }
  if (amountRand > 100000) return { ok: false, error: "Record an amount of R100,000 or less." };
  if (Math.abs(amountRand * 100 - Math.round(amountRand * 100)) > 0.000001) {
    return { ok: false, error: "Use no more than two decimal places for the amount paid." };
  }
  return { ok: true, amountRand };
}

export type ShopPreviewMode = "sale" | "credit" | "delivery" | "count";
export interface PreviewProduct {
  name: string;
  stock?: number;
  sell?: string;
}

/** Accept only the unambiguous Rand representation returned by the existing API. */
export function readRecordedRand(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^R(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function previewRand(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents) || cents < 0) return "Not available";
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `R${whole}.${String(cents % 100).padStart(2, "0")}`;
}

export interface ShopEffectPreview {
  mode: ShopPreviewMode;
  rows: { product: string; quantity: number; stockAfter: number | null; priceCents: number | null }[];
  salesCents: number | null;
  cashCents: number | null;
  customerDebtCents: number | null;
  issue: string | null;
}

/** A display-only estimate from current records. The existing tool still validates/saves. */
export function previewShopEffect(lines: ShopActionLine[], products: PreviewProduct[], mode: ShopPreviewMode): ShopEffectPreview | null {
  const validated = validateShopLines(lines, mode === "count" ? "remaining" : "qty");
  if (!validated.ok) return null;
  const grouped = new Map<string, number>();
  let issue: string | null = null;
  for (const line of lines) {
    const name = line.product.trim();
    if (mode === "count" && grouped.has(name)) issue = "Count each product once to see a reliable preview.";
    grouped.set(name, (grouped.get(name) ?? 0) + Number(line.qty));
  }
  if (issue) return { mode, rows: [], salesCents: null, cashCents: null, customerDebtCents: null, issue };
  let total: number | null = 0;
  const rows = [...grouped].map(([name, quantity]) => {
    const product = products.find(p => p.name === name);
    const stock = Number.isSafeInteger(product?.stock) && product!.stock! >= 0 ? product!.stock! : null;
    const priceCents = readRecordedRand(product?.sell);
    let stockAfter: number | null = stock === null ? null : mode === "delivery" ? stock + quantity : mode === "count" ? quantity : stock - quantity;
    if (stock === null) issue = "Some stock details are not available. Refresh the shop before recording.";
    else if (stockAfter! < 0 || (mode === "count" && quantity > stock)) {
      issue = mode === "count" ? "This count is above the recorded stock. Check the count or record a delivery first." : "This quantity is above the recorded stock. Check the quantity.";
      stockAfter = null;
    }
    const sold = mode === "delivery" ? 0 : mode === "count" ? stock === null ? null : stock - quantity : quantity;
    if (total !== null && sold !== null && priceCents !== null) total += sold * priceCents;
    else if (mode !== "delivery") total = null;
    return { product: name, quantity, stockAfter, priceCents };
  });
  if (total !== null && (!Number.isSafeInteger(total) || total < 0)) total = null;
  if (issue) {
    rows.forEach(row => { row.stockAfter = null; });
    total = null;
  }
  if (!issue && mode !== "delivery" && rows.some(row => row.priceCents === null)) {
    issue = "A selling price is not available. Refresh the shop to check the amount before recording.";
  }
  return {
    mode, rows, issue,
    salesCents: mode === "delivery" ? issue ? null : 0 : total,
    cashCents: mode === "credit" || mode === "delivery" ? issue ? null : 0 : total,
    customerDebtCents: mode === "credit" ? total : issue ? null : 0,
  };
}
