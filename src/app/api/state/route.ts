import { NextResponse } from "next/server";
import { dashboardData } from "@/lib/shop/dashboard";
import { isSameDay } from "@/lib/shop/format";
import { getStore } from "@/lib/shop/store";
import { engineDashboardUrl, workflowsEnabled } from "@/lib/workflows/client";

export const dynamic = "force-dynamic";

/** Dashboard data. ?budget=600 sizes the wholesaler list to a budget in rand. */
export async function GET(req: Request) {
  const budget = Number(new URL(req.url).searchParams.get("budget"));
  const store = getStore();
  const [snap, messages] = await Promise.all([store.load(), store.listMessages(100)]);
  const today = messages.filter((m) => isSameDay(m.createdAt, snap.now));
  return NextResponse.json({
    ...dashboardData(snap, Number.isFinite(budget) && budget > 0 ? budget : undefined),
    latestMessages: messages.slice(-12),
    autonomy: {
      onItsOwn: today.filter((m) => m.proactive).length,
      ownerMessages: today.filter((m) => m.from === "owner").length,
    },
    store: store.kind,
    agent: process.env.AGENT === "grok" && process.env.XAI_API_KEY && process.env.XAI_MODEL ? "grok" : "mock",
    workflows: { enabled: workflowsEnabled(), dashboardUrl: engineDashboardUrl() },
  });
}
