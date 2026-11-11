import { NextResponse } from "next/server";
import { z } from "zod";
import { getAgent } from "@/lib/agent";
import { runAutopilot } from "@/lib/agent/autopilot";
import { todayAt } from "@/lib/shop/format";
import { getStore } from "@/lib/shop/store";
import { sendWhatsApp } from "@/lib/whatsapp";
import { EVENTS, startWorkflow } from "@/lib/workflows/client";

export const dynamic = "force-dynamic";

const Body = z.object({
  /** "HH:MM" today in Johannesburg, or null to go back to real time. */
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
});

/**
 * Demo clock: jump the shop to a time of day, then start an autopilot cycle.
 * This is how the demo shows HlelaPlan acting on its own (morning briefing, power warning, closing cash-up).
 */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Send {"time":"HH:MM"} or {"time":null}.' }, { status: 400 });
  const store = getStore();
  const iso = parsed.data.time ? todayAt(new Date().toISOString(), parsed.data.time) : null;
  await store.setDemoClock(iso);

  if (await startWorkflow(EVENTS.autopilotCheck, { reason: `demo clock ${parsed.data.time ?? "live"}` })) {
    return NextResponse.json({ demoClock: iso, queued: true });
  }
  const result = await runAutopilot(store, getAgent());
  const whatsapp = await sendWhatsApp(result.messages.map((m) => m.text));
  return NextResponse.json({ demoClock: iso, queued: false, ...result, whatsapp });
}
