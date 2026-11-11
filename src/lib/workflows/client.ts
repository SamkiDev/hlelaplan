import { Inngest } from "inngest";

/**
 * The workflow engine (Inngest). Every autopilot cycle and every owner message runs as a
 * durable workflow: each step is recorded, retried if it fails, and visible in the Inngest dashboard.
 *
 * Local:  set INNGEST_DEV=1 and run `npm run engine` (dashboard at http://localhost:8288).
 * Cloud:  set INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY from app.inngest.com.
 * Neither set: HlelaPlan runs the same steps directly, without the engine.
 */
export const inngest = new Inngest({ id: "hlelaplan" });

export function workflowsEnabled(): boolean {
  return process.env.INNGEST_DEV === "1" || Boolean(process.env.INNGEST_EVENT_KEY);
}

export function engineDashboardUrl(): string | null {
  if (process.env.INNGEST_DEV === "1") return process.env.INNGEST_DASHBOARD_URL ?? "http://localhost:8288/runs";
  if (process.env.INNGEST_EVENT_KEY) return process.env.INNGEST_DASHBOARD_URL ?? "https://app.inngest.com";
  return null;
}

export const EVENTS = {
  messageReceived: "hlelaplan/message.received",
  autopilotCheck: "hlelaplan/autopilot.check",
} as const;

/** Starts a workflow by sending its event. Returns false if the engine can't be reached, so callers can fall back. */
export async function startWorkflow(name: string, data: Record<string, unknown>, id?: string): Promise<boolean> {
  if (!workflowsEnabled()) return false;
  try {
    await inngest.send({ name, data, ...(id ? { id } : {}) });
    return true;
  } catch (e) {
    console.warn("Workflow engine not reachable, running directly instead.", e instanceof Error ? e.message : e);
    return false;
  }
}
