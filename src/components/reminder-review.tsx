"use client";

import React from "react";
import type { DashboardData } from "@/lib/shop/dashboard";
import { ApproveReminderButton, DraftReminderButton } from "./shop-actions";

type ReviewData = Pick<DashboardData, "reminder" | "creditBook">;

/** Reviews the current saved draft and the matching credit record together. */
export function ReminderReview({
  data,
  onChanged,
  notify,
}: {
  data: ReviewData;
  onChanged: () => void;
  notify?: (text: string) => void;
}) {
  const reminder = data.reminder;
  if (!reminder) return null;

  const customer = data.creditBook.rows.find((row) => row.name === reminder.customer);
  const hasBalance = customer && Number(customer.balance.replace(/[^0-9.-]/g, "")) > 0;
  const hasDraft = Boolean(reminder.id) && reminder.text.trim().length > 0;
  const approved = reminder.status === "approved";

  return (
    <section className="panel reminder-review" aria-label="Reminder review">
      <header className="reminder-review-header">
        <h3>Reminder review</h3>
        <span className="st warn" role="status">
          {approved ? "Approved · Delivery unavailable" : reminder.stale ? "Draft · Needs refresh" : "Draft · Waiting for approval"}
        </span>
      </header>

      {customer && hasBalance && hasDraft ? (
        <>
          <dl className="reminder-evidence">
            <div><dt>Customer</dt><dd>{customer.name}</dd></div>
            <div><dt>Current balance</dt><dd>{customer.balance}</dd></div>
            <div><dt>Owed since</dt><dd>{customer.since ?? "Date unavailable"}</dd></div>
            <div><dt>Credit status</dt><dd>{customer.overdue ? "Overdue" : "Within credit period"}</dd></div>
          </dl>
          <p className="reminder-draft-label">Saved draft</p>
          <blockquote className="reminder-draft">{reminder.text}</blockquote>
          <p className="reminder-effect">
            {approved
              ? "Approval is saved. Nothing has been sent. Customer delivery is unavailable."
              : "Approving saves your decision. Customer delivery is unavailable, so this reminder will not be sent."}
          </p>
          {reminder.stale && (
            <div className="reminder-stale">
              <p role="status">
                {approved
                  ? "This approved draft reflects earlier credit or shop details. Refresh it to prepare a new reminder for review."
                  : "The credit or shop details have changed since this draft was saved. Refresh the draft, then review it before approving."}
              </p>
              <DraftReminderButton customer={reminder.customer} onChanged={onChanged} notify={notify} />
            </div>
          )}
          {!approved && !reminder.stale && reminder.status === "draft" && (
            <ApproveReminderButton
              key={reminder.id}
              customer={reminder.customer}
              reminderId={reminder.id}
              onChanged={onChanged}
              notify={notify}
            />
          )}
        </>
      ) : (
        <div className="reminder-review-unavailable">
          <p role="status">The saved draft and its credit record could not be matched. Refresh the shop before approving.</p>
          <button type="button" className="btn" onClick={onChanged}>Refresh shop</button>
        </div>
      )}
    </section>
  );
}
