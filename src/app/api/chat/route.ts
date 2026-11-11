import { NextResponse } from "next/server";
import { z } from "zod";
import { handleOwnerMessage } from "@/lib/conversation";
import { getStore } from "@/lib/shop/store";

export const dynamic = "force-dynamic";

const Body = z.object({
  message: z.string().trim().min(1).max(1000),
  requestId: z.string().max(100).optional(),
});

/** The owner sends a message from the web WhatsApp view. Real WhatsApp messages come in through /api/whatsapp. */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Send a message." }, { status: 400 });
  const { message, requestId } = parsed.data;
  const result = await handleOwnerMessage(getStore(), message, requestId ?? crypto.randomUUID());
  return NextResponse.json(result);
}
