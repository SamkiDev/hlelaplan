import { DEFAULT_SETTINGS, type CreditEntry, type Customer, type Product, type Sale, type Shop, type Snapshot } from "./types";

/**
 * Thandi's Spaza Shop: a made-up demo business.
 * Costs, minimum levels and the 7-day sales history are invented for the demo.
 */
export const DEMO_SHOP_ID = "00000000-0000-4000-8000-000000000001";

const id = () => crypto.randomUUID();

const PRODUCTS: (Omit<Product, "id"> & { history: number[] })[] = [
  { slug: "bread", name: "Bread", shortName: "bread", sellCents: 1800, costCents: 1400, stock: 10, minStock: 5, history: [8, 10, 9, 11, 7, 9, 9] },
  { slug: "milk", name: "Milk 1L", shortName: "milk", sellCents: 2000, costCents: 1600, stock: 15, minStock: 5, history: [4, 6, 5, 5, 6, 4, 5] },
  { slug: "cooking-oil", name: "Cooking oil 750ml", shortName: "cooking oil", sellCents: 4500, costCents: 3600, stock: 3, minStock: 4, history: [1, 2, 1, 2, 2, 1, 1] },
  { slug: "sugar", name: "Sugar 1kg", shortName: "sugar", sellCents: 2800, costCents: 2200, stock: 20, minStock: 6, history: [3, 2, 4, 3, 3, 3, 3] },
  { slug: "cooldrink", name: "Cooldrink 2L", shortName: "cooldrink", sellCents: 1500, costCents: 1000, stock: 24, minStock: 8, history: [7, 9, 8, 10, 6, 8, 8] },
];

function daysAgo(now: Date, days: number, hour = 12): string {
  const d = new Date(now.getTime() - days * 86_400_000);
  d.setUTCHours(hour - 2, 0, 0, 0); // hour in SAST
  return d.toISOString();
}

export function buildSeed(nowDate = new Date()): Snapshot {
  const now = nowDate.toISOString();
  const shop: Shop = {
    id: DEMO_SHOP_ID,
    name: "Thandi's Spaza Shop",
    ownerName: "Thandi",
    location: "Johannesburg",
    hasFridge: true,
  };

  const products: Product[] = [];
  const sales: Sale[] = [];
  for (const p of PRODUCTS) {
    const { history, ...rest } = p;
    const product: Product = { id: id(), ...rest };
    products.push(product);
    history.forEach((qty, i) => {
      sales.push({
        id: id(),
        productId: product.id,
        qty,
        unitCents: product.sellCents,
        unitCostCents: product.costCents,
        source: "cash",
        customerId: null,
        createdAt: daysAgo(nowDate, 7 - i, 17),
      });
    });
  }

  const sipho: Customer = { id: id(), name: "Sipho" };
  const lerato: Customer = { id: id(), name: "Lerato" };
  const dlamini: Customer = { id: id(), name: "Mam' Dlamini" };
  const creditEntries: CreditEntry[] = [
    { id: id(), customerId: sipho.id, amountCents: 5400, description: "3 bread", createdAt: daysAgo(nowDate, 14) },
    { id: id(), customerId: lerato.id, amountCents: 11600, description: "2 sugar, 3 milk", createdAt: daysAgo(nowDate, 3) },
    { id: id(), customerId: dlamini.id, amountCents: 10500, description: "4 cooldrink, 1 cooking oil", createdAt: daysAgo(nowDate, 9) },
    { id: id(), customerId: dlamini.id, amountCents: -6000, description: "paid", createdAt: daysAgo(nowDate, 2) },
  ];

  return {
    shop,
    products,
    customers: [sipho, lerato, dlamini],
    creditEntries,
    sales,
    payments: [],
    reminders: [],
    powerAlerts: [],
    audit: [],
    agentEvents: [],
    settings: { ...DEFAULT_SETTINGS },
    now,
    demoClock: null,
  };
}
