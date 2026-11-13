import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getStore } from "@/lib/shop/store";
import { isToolName, runTool } from "@/lib/shop/tools";

export const dynamic = "force-dynamic";

function sameOrigin(req: Request): boolean {
  if (req.headers.get("sec-fetch-site") === "same-origin") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const url = new URL(req.url);
    const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
    const from = new URL(origin);
    return from.protocol === `${proto}:` && from.host === host;
  } catch {
    return false;
  }
}

/**
 * The dashboard calls this endpoint from the browser, so same-origin requests are allowed.
 * Anything else needs TOOLS_API_KEY (or is refused in production), so a public deployment
 * can't be run by a stranger with curl.
 */
function authorised(req: Request): boolean {
  const expected = process.env.TOOLS_API_KEY;
  const given = req.headers.get("x-hlelaplan-key") ?? "";
  if (expected) {
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
    return sameOrigin(req);
  }
  return process.env.NODE_ENV !== "production" || sameOrigin(req);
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
