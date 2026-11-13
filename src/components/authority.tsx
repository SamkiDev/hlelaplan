"use client";

import { useState } from "react";
import type { Settings } from "@/lib/shop/types";

/** Authority: the owner decides what HlelaPlan may do on its own. */
const SWITCHES: { key: keyof Settings; label: string; help: string }[] = [
  { key: "morningBriefing", label: "Morning briefing", help: "At 07:00: low stock, what to buy and who owes money." },
  { key: "overdueReminders", label: "Draft reminders for overdue credit", help: "Writes a polite reminder when a debt passes the limit below." },
  { key: "autoApproveReminders", label: "Approve reminders without asking", help: "Off by default. This controls approval only. Customer delivery is unavailable." },
  { key: "powerWarnings", label: "Power warnings", help: "Two hours before a cut: fridge, card machine and lights checklist." },
  { key: "closingCashup", label: "Closing cash-up", help: "At 19:00: asks for sales if missing, then sends the cash-up." },
];

export function AuthorityPanel({
  settings,
  onItsOwn,
  ownerMessages,
  waitingForOk,
  onSaved,
}: {
  settings: Settings;
  onItsOwn: number;
  ownerMessages: number;
  waitingForOk: number;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(patch: Partial<Settings>) {
    setSaving(Object.keys(patch)[0]);
    setError(null);
    const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }).catch(() => null);
    if (!res?.ok) setError("Couldn't save that. If you're on Supabase, re-run supabase/schema.sql to add the settings column.");
    setSaving(null);
    onSaved();
  }

  return (
    <div className="panel">
      <h3>Authority <small>what HlelaPlan may do alone</small></h3>
      <div className="auth-stats">
        <div><b>{onItsOwn}</b><span>messages on its own today</span></div>
        <div><b>{waitingForOk}</b><span>waiting for Thandi&apos;s OK</span></div>
        <div><b>{ownerMessages}</b><span>messages from Thandi</span></div>
      </div>
      <ul className="auth">
        {SWITCHES.map((s) => {
          const on = Boolean(settings[s.key]);
          return (
            <li key={s.key}>
              <div>
                <b>{s.label}</b>
                <span>{s.help}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={s.label}
                className={`switch${on ? " on" : ""}`}
                disabled={saving !== null}
                onClick={() => save({ [s.key]: !on })}
              >
                <i />
              </button>
            </li>
          );
        })}
        <li>
          <div>
            <b>Overdue after</b>
            <span>Days before a debt counts as overdue.</span>
          </div>
          <div className="stepper">
            <button type="button" aria-label="Fewer days" disabled={saving !== null || settings.overdueDays <= 1} onClick={() => save({ overdueDays: settings.overdueDays - 1 })}>−</button>
            <span>{settings.overdueDays} days</span>
            <button type="button" aria-label="More days" disabled={saving !== null || settings.overdueDays >= 60} onClick={() => save({ overdueDays: settings.overdueDays + 1 })}>+</button>
          </div>
        </li>
      </ul>
      {error && <div className="banner" role="alert">{error}</div>}
    </div>
  );
}
