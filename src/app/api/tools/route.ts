import { NextResponse } from "next/server";
import { toolDefinitions } from "@/lib/shop/tools";

export const dynamic = "force-dynamic";

/** Lists every shop action as an OpenAI-compatible tool definition, for wiring up Grok. */
export async function GET() {
  return NextResponse.json({ tools: toolDefinitions() });
}
