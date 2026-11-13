import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildCycles, CycleStrip } from "@/components/cycle-strip";
import type { ChatMessage, TraceStep } from "@/lib/shop/types";

function message(trace: TraceStep[], text = "Reported reply."): ChatMessage {
  return { id: "message-1", from: "agent", text, trace, proactive: false, createdAt: "2026-11-13T05:00:00Z" };
}

describe("recorded agent steps", () => {
  it("describes successful read outcomes without asserting a live service or database", () => {
    const [cycle] = buildCycles([message([{ name: "get_inventory", ok: true }])], []);
    expect(cycle.check).toEqual({ ok: true, text: "1 read tool reported success. No write tool reported success." });
    expect(cycle.check.text).not.toMatch(/database|live/i);
  });

  it("counts successful write tools and excludes human approval markers", () => {
    const [cycle] = buildCycles([message([
      { name: "get_credit_book", ok: true },
      { name: "approve_credit_reminder", ok: true },
      { name: "owner approved", ok: true, human: true },
    ])], []);
    expect(cycle.check).toEqual({ ok: true, text: "1 write tool reported success." });
    expect(cycle.act).toHaveLength(2);
    expect(cycle.act.some(t => t.name === "owner approved")).toBe(false);
  });

  it("reports partial success separately from a misleading agent reply", () => {
    const [cycle] = buildCycles([message([
      { name: "record_sales", ok: true },
      { name: "record_credit", ok: false },
    ], "**I didn't change anything.** Please retry.")], []);
    expect(cycle.check).toEqual({ ok: false, text: "Partial success: 1 write tool reported success; 1 tool failed." });
    expect(cycle.tell).toBe("I didn't change anything. Please retry.");
    expect(cycle.act).toEqual([{ name: "record_sales", ok: true }, { name: "record_credit", ok: false }]);
  });

  it("does not claim rollback when only failed write outcomes were recorded", () => {
    const [cycle] = buildCycles([message([{ name: "record_sales", ok: false }], "Nothing changed")], []);
    expect(cycle.check).toEqual({ ok: false, text: "Tool failure. No successful write is recorded in this trace." });
    expect(cycle.check.text).not.toMatch(/nothing changed|rolled back|no change/i);
  });

  it("does not invent a no-change outcome when the trace is empty", () => {
    const [cycle] = buildCycles([message([], "Something went wrong, so nothing was recorded.")], []);
    expect(cycle.check.text).toBe("No tool outcomes were recorded.");
  });

  it("renders approval waiting as delivery unavailable, with outcomes and reply separated", () => {
    const html = renderToStaticMarkup(createElement(CycleStrip, {
      messages: [message([{ name: "draft_credit_reminder", ok: true }], 'Please reply "Yebo, send it" to approve.')],
      events: [],
      reduceMotion: true,
    }));
    expect(html).toContain("Recorded agent steps");
    expect(html).toContain("Shop records");
    expect(html).toContain("Reported reply");
    expect(html).toContain("Waiting for approval. Customer delivery is unavailable.");
    expect(html).not.toContain("before anything is sent");
    expect(html).not.toContain("Database confirmed");
  });
});
