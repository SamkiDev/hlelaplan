"use client";

import { Fragment, useCallback, useEffect, useState } from "react";

interface Run {
  id: string;
  status: string;
  queuedAt?: string;
  startedAt?: string;
  endedAt?: string;
  durationMs?: string;
  trigger?: { cronSchedule?: string; eventName?: string };
}

interface Step {
  id: string;
  name: string;
  status: string;
  stepType?: string;
  startedAt?: string;
  endedAt?: string;
  durationMs?: string;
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

interface RunDetail {
  run: Run & { output?: unknown };
  steps: Step[];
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

function outputText(value: unknown) {
  if (value === undefined || value === null) return null;
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return text.length > 1600 ? `${text.slice(0, 1600)}…` : text;
}

/**
 * "Workflows": the workflow engine page. It shows the functions HlelaPlan serves, their triggers,
 * and the latest runs Inngest actually executed. Each run can be opened to see its steps, so the
 * log is readable in the app without signing in to Inngest.
 */
export function WorkflowsPage() {
  const [data, setData] = useState<WorkflowData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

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

  async function toggleRun(id: string) {
    if (openRun === id) {
      setOpenRun(null);
      return;
    }
    setOpenRun(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/workflows/${id}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? String(res.status));
      setDetail(json);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "Couldn't load this run's steps.");
    } finally {
      setDetailLoading(false);
    }
  }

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
          <button className="btn" type="button" onClick={load}>Refresh</button>
          {data.engineUrl && (
            <a className="btn" href={data.engineUrl} target="_blank" rel="noreferrer">Open Inngest ↗</a>
          )}
        </div>
        <p className="wf-note">
          Every autopilot check and every owner message runs here as a durable workflow. Press{" "}
          <b>Logs</b> on a run to see each step it executed. HlelaPlan falls back to running the same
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
                <tr><th>Started</th><th>Trigger</th><th>Status</th><th className="num">Took</th><th></th></tr>
              </thead>
              <tbody>
                {f.runs.length ? f.runs.map((r) => (
                  <Fragment key={r.id}>
                    <tr>
                      <td>{at(r.startedAt ?? r.queuedAt)}</td>
                      <td>{triggerName(r)}</td>
                      <td><span className={`st ${statusClass(r.status)}`}>{r.status.toLowerCase()}</span></td>
                      <td className="num">{took(r.durationMs)}</td>
                      <td className="num">
                        <button
                          type="button"
                          className="wf-run-btn"
                          aria-expanded={openRun === r.id}
                          onClick={() => toggleRun(r.id)}
                        >
                          {openRun === r.id ? "Hide" : "Logs"}
                        </button>
                      </td>
                    </tr>
                    {openRun === r.id && (
                      <tr className="wf-detail">
                        <td colSpan={5}>
                          {detailLoading && <p className="wf-note">Loading the run&apos;s steps…</p>}
                          {detailError && <p className="wf-note">{detailError}</p>}
                          {detail && (
                            <>
                              <ol className="wf-steps">
                                {detail.steps.length ? detail.steps.map((s) => (
                                  <li key={s.id}>
                                    <span className={`st ${statusClass(s.status)}`}>{s.status.toLowerCase()}</span>
                                    <b>{s.name}</b>
                                    <span className="wf-step-meta">{at(s.startedAt)} · {took(s.durationMs)}</span>
                                  </li>
                                )) : <li><span className="wf-step-meta">The engine did not record any steps for this run.</span></li>}
                              </ol>
                              {outputText(detail.run.output) && (
                                <>
                                  <p className="wf-detail-label">What it returned</p>
                                  <pre className="wf-output">{outputText(detail.run.output)}</pre>
                                </>
                              )}
                              <p className="wf-runid">Run <span>{detail.run.id}</span></p>
                            </>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )) : (
                  <tr><td colSpan={5} className="wf-empty">No runs yet. Jump the clock or send a message and the run shows up here.</td></tr>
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
