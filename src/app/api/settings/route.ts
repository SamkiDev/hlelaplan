import { NextResponse } from "next/server";
import { z } from "zod";
import { emptyChanges } from "@/lib/shop/actions";
import { getStore } from "@/lib/shop/store";
import type { Settings } from "@/lib/shop/types";

export const dynamic = "force-dynamic";

/** Authority: the owner decides what HlelaPlan may do on its own. */
const Patch = z
  .object({
    morningBriefing: z.boolean(),
    overdueReminders: z.boolean(),
    autoApproveReminders: z.boolean(),
    powerWarnings: z.boolean(),
    closingCashup: z.boolean(),
    overdueDays: z.number().int().min(1).max(60),
  })
  .partial();

const LABELS: Record<keyof Settings, string> = {
  morningBriefing: "Morning briefing",
  overdueReminders: "Draft reminders for overdue credit",
  autoApproveReminders: "Approve reminders without asking",
  powerWarnings: "Power warnings",
  closingCashup: "Closing cash-up",
  overdueDays: "Overdue after",
};

export async function POST(req: Request) {
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !Object.keys(parsed.data).length) {
    return NextResponse.json({ error: "Send one or more authority settings to change." }, { status: 400 });
  }
  const store = getStore();
  const settings = await store.updateSettings(parsed.data);
  const snap = await store.load();
  const changes = emptyChanges();
  for (const [key, value] of Object.entries(parsed.data) as [keyof Settings, boolean | number][]) {
    const note = typeof value === "boolean" ? `${LABELS[key]}: ${value ? "on" : "off"}` : `${LABELS[key]} ${value} days`;
    changes.audit.push({ id: crypto.randomUUID(), tool: "authority", note, createdAt: snap.now });
  }
  await store.apply(changes);
  return NextResponse.json({ settings });
}
