import { beforeEach, describe, expect, it } from "vitest";
import { detectLanguage, MockAgent, parseItems } from "@/lib/agent/mock-agent";
import { MemoryStore } from "@/lib/shop/memory-store";

const CLOCK = () => new Date("2026-11-11T14:00:00Z");
let store: MemoryStore;
const agent = new MockAgent();
let n = 0;
const say = (text: string) => agent.respond(text, { store, requestId: `t${n++}` });

beforeEach(() => {
  store = new MemoryStore(CLOCK);
});

describe("parsing", () => {
  it("reads isiZulu quantities", () => {
    expect(parseItems("sipho uthathe izinkwa ezimbili ngesikweletu")).toEqual([{ product: "bread", qty: 2 }]);
  });
  it("reads an English batch", () => {
    expect(parseItems("today: bread 6, milk 6, cooldrink 10")).toEqual([
      { product: "bread", qty: 6 },
      { product: "milk", qty: 6 },
      { product: "cooldrink", qty: 10 },
    ]);
  });
  it("reads Sepedi and Tshivenda product words with numbers", () => {
    expect(parseItems("borotho 3, maswi 2")).toEqual([{ product: "bread", qty: 3 }, { product: "milk", qty: 2 }]);
    expect(parseItems("vhurotho 4")).toEqual([{ product: "bread", qty: 4 }]);
  });
  it("detects the language for the reply", () => {
    expect(detectLanguage("ngenzele i-cash-up")).toBe("zu");
    expect(detectLanguage("borotho 3 ka sekoloto")).toBe("nso");
    expect(detectLanguage("vhurotho 4")).toBe("ve");
    expect(detectLanguage("who owes me?")).toBe("en");
  });
});

describe("the full demo script", () => {
  it("runs credit, closing, cash-up, shopping list, who owes and approval", async () => {
    const credit = await say("Sipho uthathe izinkwa ezimbili ngesikweletu");
    expect(credit.reply).toMatch(/Kulungile/);
    expect(credit.reply).toMatch(/R90/);
    expect(credit.trace.map((t) => t.name)).toContain("record_credit");

    const closing = await say("Today: bread 6, milk 6, cooldrink 10");
    expect(closing.reply).toMatch(/R378/);
    expect(closing.reply).toMatch(/Low stock/);

    const cashup = await say("Ngenzele i-cash-up");
    expect(cashup.reply).toMatch(/R414/);
    expect(cashup.reply).toMatch(/R106/);

    const list = await say("What must I buy tomorrow? I have R600");
    expect(list.reply).toMatch(/R454/);

    const owes = await say("Who owes me?");
    expect(owes.reply).toMatch(/R251/);
    expect(owes.reply).toMatch(/Yebo, send it/);

    const approve = await say("Yebo, send it");
    expect(approve.reply).toMatch(/approved/);
    expect(approve.trace.some((t) => t.human)).toBe(true);
  });

  it("explains oversell errors without changing stock", async () => {
    const r = await say("today: cooking oil 9");
    expect(r.reply).toMatch(/didn't change anything/);
    expect((await store.load()).products.find((p) => p.slug === "cooking-oil")!.stock).toBe(3);
  });

  it("asks when the quantity is missing", async () => {
    const r = await say("Sipho took bread on credit");
    expect(r.reply).toMatch(/How many/);
  });
});
