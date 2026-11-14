import { NextResponse } from "next/server";
import { workflowsEnabled } from "@/lib/workflows/client";

export const dynamic = "force-dynamic";

const CLOUD_API = "https://api.inngest.com/v2";
const DEV_API = "http://localhost:8288/api/v2";

interface Span {
  id: string;
  name: string;
  stepId?: string;
  stepType?: string;
  status: string;
  startedAt?: string;
  endedAt?: string;
  durationMs?: string;
}

async function api<T>(base: string, path: string, key?: string): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    headers: key ? { Authorization: `Bearer ${key}` } : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return (await res.json()) as T;
}

/** One run, with its steps: the same information the Inngest run log shows. */
export async function GET(_req: Request, { params }: { params: Promise<{ runId: string }> }) {
  if (!workflowsEnabled()) {
    return NextResponse.json({ error: "The workflow engine is switched off." }, { status: 503 });
  }

  const { runId } = await params;
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(runId)) {
    return NextResponse.json({ error: "That is not a valid run id." }, { status: 400 });
  }

  const dev = process.env.INNGEST_DEV === "1";
  const base = dev ? DEV_API : CLOUD_API;
  const key = dev ? undefined : process.env.INNGEST_SIGNING_KEY;

  try {
    const [run, trace] = await Promise.all([
      api<{ data: Record<string, unknown> }>(base, `/runs/${runId}?includeOutput=true`, key),
      api<{ data: { rootSpan?: { children?: Span[] } } }>(base, `/runs/${runId}/trace`, key),
    ]);

    // The trace repeats each step (schedule + execution). Keep one per step, showing the
    // longest span, and drop the engine's own finalization noise.
    const steps = new Map<string, Span>();
    for (const span of trace.data.rootSpan?.children ?? []) {
      if (!span.stepId || span.stepType === "FINALIZATION") continue;
      const previous = steps.get(span.stepId);
      if (!previous || Number(span.durationMs) > Number(previous.durationMs)) steps.set(span.stepId, span);
    }

    return NextResponse.json({
      run: run.data,
      steps: [...steps.values()].sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt))),
      fetchedAt: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "The workflow engine did not answer." },
      { status: 502 },
    );
  }
}
