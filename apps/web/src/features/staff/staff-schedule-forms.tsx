"use client";

import { useFormStatus } from "react-dom";
import { saveStaffHours } from "./staff-schedule-actions";
import { scheduleWeekdays, type StaffHoursEntry } from "./staff-schedule";

export function AddStaffHours({
  staffId,
  today,
}: {
  staffId: string;
  today: string;
}) {
  return (
    <form
      className="workspace-editor staff-hours-add"
      action={saveStaffHours.bind(null, staffId, { type: "create" })}
    >
      <div className="staff-fields staff-hours-fields">
        <div className="workspace-field">
          <label htmlFor="staff-hours-day">Weekday</label>
          <select name="weekday" id="staff-hours-day" defaultValue="" required>
            <option value="">Choose a day</option>
            {scheduleWeekdays.map((day, index) => (
              <option key={day} value={index + 1}>
                {day}
              </option>
            ))}
          </select>
        </div>
        <div className="workspace-field">
          <label htmlFor="staff-hours-start">Start time</label>
          <input type="time" id="staff-hours-start" name="startsAt" required />
        </div>
        <div className="workspace-field">
          <label htmlFor="staff-hours-end">End time</label>
          <input
            type="time"
            id="staff-hours-end"
            name="endsAt"
            required
            aria-describedby="staff-hours-midnight"
          />
          <span id="staff-hours-midnight" className="staff-account-help">
            Use 00:00 for midnight at the end of the day.
          </span>
        </div>
        <div className="workspace-field">
          <label htmlFor="staff-hours-from">Effective from</label>
          <input
            type="date"
            id="staff-hours-from"
            name="effectiveFrom"
            defaultValue={today}
            max="9999-12-31"
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="staff-hours-through">
            Effective through <span>(optional)</span>
          </label>
          <input
            type="date"
            id="staff-hours-through"
            name="effectiveTo"
            max="9999-12-31"
          />
        </div>
      </div>
      <HoursButton label="Add working hours" primary />
    </form>
  );
}

export function ChangeStaffHours({
  staffId,
  entry,
  today,
}: {
  staffId: string;
  entry: StaffHoursEntry;
  today: string;
}) {
  return (
    <details className="staff-hours-controls">
      <summary>Manage block</summary>
      {entry.canEnd && (
        <form
          action={saveStaffHours.bind(null, staffId, {
            type: "end",
            id: entry.id,
            revision: entry.revision,
          })}
        >
          <div className="workspace-field">
            <label htmlFor={`through-${entry.id}`}>Effective through</label>
            <input
              type="date"
              id={`through-${entry.id}`}
              name="effectiveTo"
              min={today}
              max={entry.effectiveTo ?? "9999-12-31"}
              required
            />
          </div>
          <HoursButton label="Set end date" />
        </form>
      )}
      {entry.canCancel && (
        <form
          action={saveStaffHours.bind(null, staffId, {
            type: "cancel",
            id: entry.id,
            revision: entry.revision,
          })}
        >
          <HoursButton label="Cancel upcoming block" />
        </form>
      )}
    </details>
  );
}

function HoursButton({
  label,
  primary = false,
}: {
  label: string;
  primary?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={primary ? "workspace-primary" : "workspace-sign-out"}
      disabled={pending}
    >
      {pending ? "Saving…" : label}
    </button>
  );
}
