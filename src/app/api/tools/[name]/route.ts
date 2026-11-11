import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getStore } from "@/lib/shop/store";
import { isToolName, runTool } from "@/lib/shop/tools";

export const dynamic = "force-dynamic";

function authorised(req: Request): boolean {
  const expected = process.env.TOOLS_API_KEY;
  if (!expected) return true; // open in local development; set TOOLS_API_KEY before deploying
  const given = req.headers.get("x-hlelaplan-key") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Runs one shop action over HTTP, e.g. POST /api/tools/record_sales {"items":[{"product":"bread","qty":2}]}.
 * This is how an external agent (such as Grok Bot) can call HlelaPlan.
 * Send an Idempotency-Key header so a retried call isn't recorded twice.
 */
export async function POST(req: Request, { params }: { params: Promise<{ name: string }> }) {
  if (!authorised(req)) return NextResponse.json({ ok: false, error: "Not authorised." }, { status: 401 });
  const { name } = await params;
  if (!isToolName(name)) return NextResponse.json({ ok: false, error: `Unknown action "${name}".` }, { status: 404 });
  const input = await req.json().catch(() => ({}));
  const key = req.headers.get("idempotency-key") ?? undefined;
  const result = await runTool(getStore(), name, input, key ? `http:${key}` : undefined);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
