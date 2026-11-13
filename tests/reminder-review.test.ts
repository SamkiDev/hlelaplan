import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReminderReview } from "@/components/reminder-review";
import { CreditActions } from "@/components/shop-actions";
import { dashboardData } from "@/lib/shop/dashboard";
import { MemoryStore } from "@/lib/shop/memory-store";
import { runTool } from "@/lib/shop/tools";

const CLOCK = () => new Date("2026-11-13T05:00:00Z");
const onChanged = () => {};
const renderReview = (data: ReturnType<typeof dashboardData>) =>
  renderToStaticMarkup(createElement(ReminderReview, { data, onChanged }));

async function draft() {
  const store = new MemoryStore(CLOCK);
  const result = await runTool(store, "draft_credit_reminder", { customer: "Sipho" }, "review-draft");
  expect(result.ok).toBe(true);
  return store;
}

describe("saved reminder review", () => {
  it("shows the draft with the matching balance and an approval control", async () => {
    const store = await draft();
    const data = dashboardData(await store.load());
    const html = renderReview(data);
    expect(html).toContain("Reminder review");
    expect(html).toContain("Sipho");
    expect(html).toContain("R54");
    expect(html).toContain("Overdue");
    expect(html).toContain("Draft · Waiting for approval");
    expect(html).toContain("Approve reminder</button>");
    expect(html).toContain("this reminder will not be sent");
    expect(html).toContain(data.reminder!.text.replaceAll("'", "&#x27;"));
  });

  it("shows approved without a send claim or another approval control after the real transition", async () => {
    const store = await draft();
    const reviewed = dashboardData(await store.load()).reminder!;
    const result = await runTool(store, "approve_credit_reminder", { customer: reviewed.customer, reminderId: reviewed.id }, "review-approve");
    expect(result.ok).toBe(true);
    const html = renderReview(dashboardData(await store.load()));
    expect(html).toContain("Approved · Delivery unavailable");
    expect(html).toContain("Nothing has been sent.");
    expect(html).not.toContain("Approve reminder</button>");
    expect(html).not.toContain("Draft · Waiting for approval");
  });

  it("hides an obsolete reminder when the matching debt is cleared", async () => {
    const store = await draft();
    const paid = await runTool(store, "record_credit_payment", { customer: "Sipho", amountRand: 54 }, "review-paid");
    expect(paid.ok).toBe(true);
    const data = dashboardData(await store.load());
    expect(data.reminder).toBeNull();
    expect(renderReview(data)).toBe("");
  });

  it("does not offer approval when the draft has no matching credit record", async () => {
    const store = await draft();
    const data = dashboardData(await store.load());
    data.creditBook.rows = data.creditBook.rows.filter(row => row.name !== "Sipho");
    const html = renderReview(data);
    expect(html).toContain("could not be matched");
    expect(html).toContain("Refresh shop</button>");
    expect(html).not.toContain("Approve reminder</button>");
    expect(html).not.toContain("Lerato");
  });

  it("does not offer approval without a positive balance or exact draft text", async () => {
    const store = await draft();
    const data = dashboardData(await store.load());
    data.creditBook.rows.find(row => row.name === "Sipho")!.balance = "R0";
    expect(renderReview(data)).not.toContain("Approve reminder</button>");
    data.creditBook.rows.find(row => row.name === "Sipho")!.balance = "R54";
    data.reminder!.text = "";
    expect(renderReview(data)).not.toContain("Approve reminder</button>");
  });

  it("keeps the draft builder separate from approval of a saved draft", async () => {
    const store = await draft();
    const data = dashboardData(await store.load());
    const html = renderToStaticMarkup(createElement(CreditActions, { data, onChanged, reminderCustomer: "Sipho" }));
    expect(html).toContain("Draft reminder</button>");
    expect(html).not.toContain("Approve latest draft");
    expect(html).not.toContain("draft-preview");
  });

  it("approves exactly the newest displayed draft when two drafts share a timestamp", async () => {
    const store = await draft();
    const first = dashboardData(await store.load()).reminder!;
    await runTool(store, "record_credit_payment", { customer: "Sipho", amountRand: 20 }, "part-payment");
    await runTool(store, "draft_credit_reminder", { customer: "Sipho" }, "second-draft");
    const reviewed = dashboardData(await store.load()).reminder!;
    expect(reviewed.id).not.toBe(first.id);
    expect(reviewed.text).toContain("R34");
    expect(reviewed.stale).toBe(false);
    const before = await store.load();
    expect(before.reminders[0].createdAt).toBe(before.reminders[1].createdAt);
    const result = await runTool(store, "approve_credit_reminder", { customer: reviewed.customer, reminderId: reviewed.id });
    expect(result.ok).toBe(true);
    const after = await store.load();
    expect(after.reminders.find(r => r.id === first.id)?.status).toBe("draft");
    expect(after.reminders.find(r => r.id === reviewed.id)?.status).toBe("approved");
    expect(dashboardData(after).reminder).toMatchObject({ id: reviewed.id, status: "approved", text: reviewed.text });
  });

  it("keeps no-id callers compatible and chooses the later insertion on tied timestamps", async () => {
    const store = await draft();
    const firstId = dashboardData(await store.load()).reminder!.id;
    await runTool(store, "draft_credit_reminder", { customer: "Sipho" }, "later-draft");
    const latest = dashboardData(await store.load()).reminder!;
    expect(latest.id).not.toBe(firstId);
    const result = await runTool(store, "approve_credit_reminder", { customer: "Sipho" });
    expect(result.ok).toBe(true);
    const after = await store.load();
    expect(after.reminders.find(r => r.id === firstId)?.status).toBe("draft");
    expect(after.reminders.find(r => r.id === latest.id)?.status).toBe("approved");
  });

  it.each(["unknown", "wrong customer", "already approved"] as const)("rejects a %s reminder id without writes", async (kind) => {
    const store = await draft();
    const reviewed = dashboardData(await store.load()).reminder!;
    if (kind === "already approved") {
      await runTool(store, "approve_credit_reminder", { customer: "Sipho", reminderId: reviewed.id });
    }
    const before = await store.load();
    const result = await runTool(store, "approve_credit_reminder", {
      customer: kind === "wrong customer" ? "Lerato" : "Sipho",
      reminderId: kind === "unknown" ? "00000000-0000-4000-8000-000000000099" : reviewed.id,
    });
    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.error).toContain("Refresh the shop");
    expect(await store.load()).toEqual(before);
  });

  it("refuses a reviewed id if a newer draft appeared after review, even with identical text", async () => {
    const store = await draft();
    const reviewed = dashboardData(await store.load()).reminder!;
    await runTool(store, "draft_credit_reminder", { customer: "Sipho" }, "new-after-review");
    const current = dashboardData(await store.load()).reminder!;
    expect(current.text).toBe(reviewed.text);
    expect(current.id).not.toBe(reviewed.id);
    const before = await store.load();
    const result = await runTool(store, "approve_credit_reminder", { customer: "Sipho", reminderId: reviewed.id });
    expect(result.ok).toBe(false);
    expect(await store.load()).toEqual(before);
  });

  it("blocks changed-balance approval at the action boundary until the draft is refreshed", async () => {
    const store = await draft();
    const reviewed = dashboardData(await store.load()).reminder!;
    await runTool(store, "record_credit_payment", { customer: "Sipho", amountRand: 20 }, "changed-after-review");
    const before = await store.load();
    for (const input of [{ customer: "Sipho", reminderId: reviewed.id }, { customer: "Sipho" }]) {
      const result = await runTool(store, "approve_credit_reminder", input);
      expect(result.ok).toBe(false);
      expect(result.ok ? "" : result.error).toContain("Create a fresh draft");
      expect(await store.load()).toEqual(before);
    }
    const staleData = dashboardData(before);
    expect(staleData.reminder).toMatchObject({ id: reviewed.id, stale: true });
    const staleHtml = renderReview(staleData);
    expect(staleHtml).toContain("Draft · Needs refresh");
    expect(staleHtml).toContain("Refresh draft</button>");
    expect(staleHtml).not.toContain("Approve reminder</button>");
    await runTool(store, "draft_credit_reminder", { customer: "Sipho" }, "refresh-for-current-balance");
    const fresh = dashboardData(await store.load());
    expect(fresh.reminder!.text).toContain("R34");
    expect(fresh.reminder!.stale).toBe(false);
    expect(renderReview(fresh)).toContain("Approve reminder</button>");
    const approved = await runTool(store, "approve_credit_reminder", { customer: "Sipho", reminderId: fresh.reminder!.id });
    expect(approved.ok).toBe(true);
  });

  it("keeps an approved stale draft visibly historical and offers a fresh draft without reapproval", async () => {
    const store = await draft();
    const reviewed = dashboardData(await store.load()).reminder!;
    await runTool(store, "approve_credit_reminder", { customer: "Sipho", reminderId: reviewed.id });
    await runTool(store, "record_credit_payment", { customer: "Sipho", amountRand: 20 }, "payment-after-approval");
    const html = renderReview(dashboardData(await store.load()));
    expect(html).toContain("Approved · Delivery unavailable");
    expect(html).toContain("reflects earlier credit or shop details");
    expect(html).toContain("Refresh draft</button>");
    expect(html).not.toContain("Approve reminder</button>");
  });
});
