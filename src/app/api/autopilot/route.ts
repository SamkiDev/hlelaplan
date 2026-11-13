import { NextResponse } from "next/server";
import { getAgent } from "@/lib/agent";
import { runAutopilot } from "@/lib/agent/autopilot";
import { getStore } from "@/lib/shop/store";
import { sendWhatsApp } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/**
 * Runs the autopilot once: checks the shop and messages the owner if something needs attention.
 * Call it from a scheduler every 15 minutes or so (e.g. Vercel Cron or cron-job.org) with
 * the header  Authorization: Bearer <CRON_SECRET>.
 */
async function run(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    // On a public deployment, an unauthenticated autopilot endpoint lets anyone
    // burn the AI quota and send WhatsApp messages. Refuse until it is set.
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Set CRON_SECRET before running the autopilot in production." },
        { status: 503 },
      );
    }
  } else if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not authorised." }, { status: 401 });
  }
  const store = getStore();
  const result = await runAutopilot(store, getAgent());
  const whatsapp = await sendWhatsApp(result.messages.map((m) => m.text));
  return NextResponse.json({ ...result, whatsapp });
}

export const GET = run;
export const POST = run;
