import { NextResponse } from "next/server";
import { engineDashboardUrl, workflowsEnabled } from "@/lib/workflows/client";

export const dynamic = "force-dynamic";

const APP_ID = "hlelaplan";
const CLOUD_API = "https://api.inngest.com/v2";
const DEV_API = "http://localhost:8288/api/v2";

/** The workflows this app serves, described in plain language for the dashboard. */
const DEFINITIONS = [
  {
    id: "autopilot-cycle",
    name: "Autopilot cycle",
    what: "Checks the shop, decides what needs attention, messages Thandi, and records every step.",
    triggers: [
      { kind: "cron", label: "Every day at 07:00, 16:00 and 19:00 (Johannesburg)" },
      { kind: "event", label: "hlelaplan/autopilot.check" },
    ],
  },
  {
    id: "owner-message",
    name: "Owner message",
    what: "Saves Thandi's message, lets the agent reply with shop tools, then starts an autopilot check.",
    triggers: [{ kind: "event", label: "hlelaplan/message.received" }],
  },
];

interface InngestRun {
  id: string;
  status: string;
  queuedAt?: string;
  startedAt?: string;
  endedAt?: string;
  durationMs?: string;
  trigger?: { cronSchedule?: string; eventName?: string };
}

let cache: { at: number; body: Record<string, unknown> } | null = null;

async function api<T>(base: string, path: string, key?: string): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    headers: key ? { Authorization: `Bearer ${key}` } : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return (await res.json()) as T;
}

export async function GET() {
  const enabled = workflowsEnabled();
  const engineUrl = engineDashboardUrl();

  if (!enabled) {
    return NextResponse.json({
      enabled: false,
      engineUrl: null,
      connected: false,
      functions: DEFINITIONS.map((f) => ({ ...f, runs: [] })),
      fetchedAt: new Date().toISOString(),
    });
  }

  if (cache && Date.now() - cache.at < 15_000) {
    return NextResponse.json(cache.body);
  }

  const dev = process.env.INNGEST_DEV === "1";
  const base = dev ? DEV_API : CLOUD_API;
  const key = dev ? undefined : process.env.INNGEST_SIGNING_KEY;

  let error: string | null = null;

  try {
    const [appInfo, ...runs] = await Promise.all([
      api<{ data?: { latestSync?: { status?: string; syncedAt?: string; url?: string; functionCount?: number } } }>(base, `/apps/${APP_ID}`, key),
      ...DEFINITIONS.map((f) =>
        api<{ data: InngestRun[] }>(base, `/apps/${APP_ID}/functions/${f.id}/runs?limit=6`, key),
      ),
    ]);

    const body = {
      enabled: true,
      engineUrl,
      connected: true,
      app: {
        id: APP_ID,
        syncStatus: appInfo.data?.latestSync?.status ?? "unknown",
        syncedAt: appInfo.data?.latestSync?.syncedAt ?? null,
        url: appInfo.data?.latestSync?.url ?? null,
        functionCount: appInfo.data?.latestSync?.functionCount ?? DEFINITIONS.length,
      },
      functions: DEFINITIONS.map((f, i) => ({ ...f, runs: runs[i]?.data ?? [] })),
      fetchedAt: new Date().toISOString(),
    };
    cache = { at: Date.now(), body };
    return NextResponse.json(body);
  } catch (e) {
    error = e instanceof Error ? e.message : "The workflow engine did not answer.";
  }

  // The engine is configured but the control API did not answer. Say so, and still show the
  // workflow definitions so the page never looks empty.
  return NextResponse.json({
    enabled: true,
    engineUrl,
    connected: false,
    error,
    functions: DEFINITIONS.map((f) => ({ ...f, runs: [] })),
    fetchedAt: new Date().toISOString(),
  });
}
