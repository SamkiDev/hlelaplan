import { beforeEach, describe, expect, it } from "vitest";
import { runAutopilot } from "@/lib/agent/autopilot";
import { MockAgent } from "@/lib/agent/mock-agent";
import { handleOwnerMessage } from "@/lib/conversation";
import { todayAt } from "@/lib/shop/format";
import { MemoryStore } from "@/lib/shop/memory-store";

const REAL = new Date("2026-11-11T08:00:00Z");
const at = (hhmm: string) => todayAt(REAL.toISOString(), hhmm);
const agent = new MockAgent();
let store: MemoryStore;

beforeEach(async () => {
  store = new MemoryStore(() => REAL);
  await store.reset(at("06:30"));
});

describe("autopilot", () => {
  it("does nothing before opening time", async () => {
    const r = await runAutopilot(store, agent);
    expect(r.messages).toHaveLength(0);
  });

  it("sends a morning briefing and drafts a reminder for the most overdue customer at 07:00", async () => {
    await store.setDemoClock(at("07:00"));
    const r = await runAutopilot(store, agent);
    expect(r.events.map((e) => e.trigger)).toEqual(["morning_briefing", "overdue_credit"]);
    expect(r.messages[0].text).toMatch(/Good morning Thandi/);
    expect(r.messages[0].text).toMatch(/Cooking oil/);
    expect(r.messages[1].text).toMatch(/Sipho/);
    expect(r.messages[1].text).toMatch(/Yebo, send it/);
    expect(r.messages.every((m) => m.proactive)).toBe(true);
    expect(r.events[1].reasoning).toMatch(/14 days/);
    expect(r.events[1].actions).toEqual(["draft_credit_reminder"]);
  });

  it("never sends the same check twice in a day", async () => {
    await store.setDemoClock(at("07:00"));
    await runAutopilot(store, agent);
    await store.setDemoClock(at("08:00"));
    const again = await runAutopilot(store, agent);
    expect(again.messages).toHaveLength(0);
  });

  it("warns about power two hours before the simulated interruption", async () => {
    await store.setDemoClock(at("16:00"));
    const r = await runAutopilot(store, agent);
    const power = r.events.find((e) => e.trigger === "power_warning");
    expect(power?.reasoning).toMatch(/120 minutes/);
    expect(r.messages.some((m) => /Power alert/.test(m.text))).toBe(true);
  });

  it("nudges at closing when no sales were reported, then sends the cash-up once they arrive", async () => {
    await store.setDemoClock(at("19:00"));
    const first = await runAutopilot(store, agent);
    expect(first.events.map((e) => e.trigger)).toContain("closing_nudge");

    const r = await handleOwnerMessage(store, "Today: bread 6, milk 6, cooldrink 10", "t-closing");
    expect(r.reply.text).toMatch(/R378/);
    expect(r.proactive.map((m) => m.text).join("\n")).toMatch(/Closing time · cash-up/);
    expect(r.proactive[0].text).toMatch(/For tomorrow, buy/);
  });

  it("doesn't count credit as the day's sales report at closing", async () => {
    await handleOwnerMessage(store, "Lerato uthathe izinkwa ezimbili ngesikweletu", "t-credit");
    await store.setDemoClock(at("19:00"));
    const r = await runAutopilot(store, agent);
    const triggers = r.events.map((e) => e.trigger);
    expect(triggers).toContain("closing_nudge");
    expect(triggers).not.toContain("closing_cashup");
  });

  it("respects the authority switches", async () => {
    await store.updateSettings({ morningBriefing: false, overdueDays: 20 });
    await store.setDemoClock(at("07:00"));
    const r = await runAutopilot(store, agent);
    expect(r.events).toHaveLength(0); // no briefing, and nobody is 20+ days overdue
  });

  it("approves reminders itself only when the owner allows it", async () => {
    await store.updateSettings({ autoApproveReminders: true });
    await store.setDemoClock(at("07:00"));
    const r = await runAutopilot(store, agent);
    const overdue = r.events.find((e) => e.trigger === "overdue_credit")!;
    expect(overdue.actions).toEqual(["draft_credit_reminder", "approve_credit_reminder"]);
    expect((await store.load()).reminders[0].status).toBe("approved");
  });

  it("keeps the shared conversation for both views", async () => {
    await store.setDemoClock(at("07:00"));
    await runAutopilot(store, agent);
    await handleOwnerMessage(store, "Yebo, send it", "t-yes");
    const msgs = await store.listMessages();
    expect(msgs.map((m) => m.from)).toEqual(["agent", "agent", "owner", "agent"]);
    expect(msgs[3].text).toMatch(/approved/);
    const snap = await store.load();
    expect(snap.reminders[0].status).toBe("approved");
  });
});
