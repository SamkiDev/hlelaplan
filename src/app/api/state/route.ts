import { NextResponse } from "next/server";
import { dashboardData } from "@/lib/shop/dashboard";
import { getStore } from "@/lib/shop/store";

export const dynamic = "force-dynamic";

/** Dashboard data. ?budget=600 sizes the wholesaler list to a budget in rand. */
export async function GET(req: Request) {
  const budget = Number(new URL(req.url).searchParams.get("budget"));
  const store = getStore();
  const snap = await store.load();
  const messages = await store.listMessages(6);
  return NextResponse.json({
    ...dashboardData(snap, Number.isFinite(budget) && budget > 0 ? budget : undefined),
    latestMessages: messages,
    store: store.kind,
    agent: process.env.AGENT === "grok" && process.env.XAI_API_KEY && process.env.XAI_MODEL ? "grok" : "mock",
  });
}
