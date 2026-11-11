import { NextResponse } from "next/server";
import { getStore } from "@/lib/shop/store";

export const dynamic = "force-dynamic";

/** The shared WhatsApp conversation, polled by the phone view and the dashboard. */
export async function GET() {
  const store = getStore();
  const [messages, snap] = await Promise.all([store.listMessages(100), store.load()]);
  return NextResponse.json({ messages, now: snap.now, demoClock: snap.demoClock });
}
