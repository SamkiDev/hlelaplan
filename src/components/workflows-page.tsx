"use client";

import { useCallback, useEffect, useState } from "react";

interface Run {
  id: string;
  status: string;
  queuedAt?: string;
  startedAt?: string;
  endedAt?: string;
  durationMs?: string;
  trigger?: { cronSchedule?: string; eventName?: string };
}

interface WorkflowFunction {
  id: string;
  name: string;
  what: string;
  triggers: { kind: string; label: string }[];
  runs: Run[];
}

interface WorkflowData {
  enabled: boolean;
  connected: boolean;
  engineUrl: string | null;
  error?: string;
  app?: { id: string; syncStatus: string; syncedAt: string | null; url: string | null; functionCount: number };
  functions: WorkflowFunction[];
  fetchedAt: string;
}

const TZ = "Africa/Johannesburg";

function at(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-ZA", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short",
    hour12: false,
    timeZone: TZ,
  });
}

function took(ms?: string) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "—";
  return n < 1000 ? `${n} ms` : `${(n / 1000).toFixed(1)} s`;
}

function statusClass(status: string) {
  if (status === "COMPLETED") return "ok";
  if (status === "FAILED" || status === "CANCELLED") return "bad";
  return "warn";
}

function triggerName(run: Run) {
  if (run.trigger?.cronSchedule) return "Schedule";
  return run.trigger?.eventName ?? "—";
}

/**
 * "Workflows": the workflow engine page. It shows the functions HlelaPlan serves, their triggers,
 * and the latest runs Inngest actually executed — so the engine is visible in the app itself.
 */
export function WorkflowsPage() {
  const [data, setData] = useState<WorkflowData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/workflows", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData(await res.json());
      setError(null);
    } catch {
      setError("Can't reach the workflow engine right now. Retrying…");
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);

  if (!data) {
    return (
      <div className="panel">
        <h3>Workflows <small>loading</small></h3>
        <div className="empty">Reading the workflow engine…</div>
      </div>
    );
  }

  return (
    <>
      <div className="panel">
        <h3>Workflow engine <small>Inngest</small></h3>
        <div className="wf-status">
          <span className={`st ${data.connected ? "ok" : data.enabled ? "warn" : "bad"}`}>
            {data.connected ? "Connected" : data.enabled ? "Configured, not answering" : "Switched off"}
          </span>
          {data.app && (
            <span className="wf-meta">
              App <b>{data.app.id}</b> · last sync <b>{at(data.app.syncedAt)}</b> ·{" "}
              <b>{data.app.functionCount} function{data.app.functionCount === 1 ? "" : "s"}</b>
            </span>
          )}
          {data.engineUrl && (
            <a className="btn" href={data.engineUrl} target="_blank" rel="noreferrer">Open Inngest ↗</a>
          )}
        </div>
        <p className="wf-note">
          Every autopilot check and every owner message runs here as a durable workflow. Each step is
          recorded, retried if it fails, and can be replayed. HlelaPlan falls back to running the same
          steps directly when the engine is off.
        </p>
        {error && <div className="banner" role="status">{error}</div>}
        {!error && data.error && (
          <div className="banner" role="status">The engine did not answer: {data.error}</div>
        )}
      </div>

      {data.functions.map((f) => (
        <div className="panel" key={f.id}>
          <h3>{f.name} <small>{f.id}</small></h3>
          <p className="wf-what">{f.what}</p>
          <div className="wf-triggers">
            {f.triggers.map((t, i) => (
              <span className="tool" key={i}>{t.kind}: {t.label}</span>
            ))}
          </div>
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr><th>Started</th><th>Trigger</th><th>Status</th><th className="num">Took</th></tr>
              </thead>
              <tbody>
                {f.runs.length ? f.runs.map((r) => (
                  <tr key={r.id}>
                    <td>{at(r.startedAt ?? r.queuedAt)}</td>
                    <td>{triggerName(r)}</td>
                    <td><span className={`st ${statusClass(r.status)}`}>{r.status.toLowerCase()}</span></td>
                    <td className="num">{took(r.durationMs)}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={4} className="wf-empty">No runs yet. Jump the clock or send a message and the run shows up here.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <p className="wf-foot">Checked {at(data.fetchedAt)} · refreshes every 15 seconds</p>
    </>
  );
}
