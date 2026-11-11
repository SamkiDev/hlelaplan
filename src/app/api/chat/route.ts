import { NextResponse } from "next/server";
import { z } from "zod";
import { handleOwnerMessage } from "@/lib/conversation";
import { getStore } from "@/lib/shop/store";
import { EVENTS, startWorkflow } from "@/lib/workflows/client";

export const dynamic = "force-dynamic";

const Body = z.object({
  message: z.string().trim().min(1).max(1000),
  requestId: z.string().max(100).optional(),
});

/**
 * The owner sends a message from the web WhatsApp view. With the workflow engine on, this starts an
 * "Owner message" workflow and returns at once (the view waits for the reply to appear); otherwise it
 * handles the message directly. Real WhatsApp messages come in through /api/whatsapp.
 */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Send a message." }, { status: 400 });
  const { message } = parsed.data;
  const requestId = parsed.data.requestId ?? crypto.randomUUID();

  if (await startWorkflow(EVENTS.messageReceived, { text: message, requestId, channel: "web" }, requestId)) {
    return NextResponse.json({ queued: true, requestId });
  }
  const result = await handleOwnerMessage(getStore(), message, requestId);
  return NextResponse.json({ queued: false, ...result });
}
