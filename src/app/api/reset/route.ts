import { NextResponse } from "next/server";
import { todayAt } from "@/lib/shop/format";
import { getStore } from "@/lib/shop/store";

export const dynamic = "force-dynamic";

/**
 * Wipes the shop, reloads Thandi's demo data, clears the chat and sets the demo clock to 06:30,
 * ready for the 07:00 morning briefing. Always allowed for in-memory data; on Supabase only when ALLOW_DEMO_RESET=true.
 */
export async function POST() {
  const store = getStore();
  if (store.kind !== "memory" && process.env.ALLOW_DEMO_RESET !== "true") {
    return NextResponse.json({ error: "Demo reset is switched off." }, { status: 403 });
  }
  await store.reset(todayAt(new Date().toISOString(), "06:30"));
  return NextResponse.json({ ok: true });
}
