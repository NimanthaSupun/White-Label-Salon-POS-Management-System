import Link from "next/link";
import { AddStaffHours, ChangeStaffHours } from "./staff-schedule-forms";
import {
  scheduleWeekdays,
  staffHoursError,
  type StaffHours,
  type StaffHoursEntry,
} from "./staff-schedule";
import { staffPath } from "./staff";

const labels = {
  current: "In effect",
  upcoming: "Upcoming",
  ended: "Ended",
  cancelled: "Cancelled",
};
const notices: Readonly<Record<string, string>> = {
  create: "Working hours added.",
  end: "End date saved.",
  cancel: "Upcoming block cancelled.",
};

export function StaffSchedulePanel({
  staffId,
  archived,
  data,
  notice,
  errorCode,
}: {
  staffId: string;
  archived: boolean;
  data?: StaffHours;
  notice: unknown;
  errorCode: unknown;
}) {
  const error = staffHoursError(errorCode);
  const message =
    typeof notice === "string" && Object.hasOwn(notices, notice)
      ? notices[notice]
      : undefined;
  const scheduled =
    data?.entries.filter(
      ({ state }) => state === "current" || state === "upcoming",
    ) ?? [];
  const history =
    data?.entries.filter(
      ({ state }) => state === "ended" || state === "cancelled",
    ) ?? [];

  return (
    <section
      className="workspace-panel staff-account staff-details"
      id="working-hours"
      aria-labelledby="staff-hours-heading"
    >
      <h2 id="staff-hours-heading">Working hours</h2>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {data ? (
        <>
          {message && (
            <p className="workspace-notice" role="status">
              {message}
            </p>
          )}
          <p className="staff-account-help">Weekly hours · {data.timezone}</p>
          {scheduled.length ? (
            <ScheduleList
              entries={scheduled}
              staffId={staffId}
              today={data.today}
            />
          ) : (
            <p className="staff-account-help">No current or upcoming hours.</p>
          )}
          {!archived && <AddStaffHours staffId={staffId} today={data.today} />}
          {history.length > 0 && (
            <details className="staff-hours-history">
              <summary>Schedule history</summary>
              <ScheduleList
                entries={history}
                staffId={staffId}
                today={data.today}
              />
            </details>
          )}
        </>
      ) : (
        <div>
          <p role="alert">Working hours are temporarily unavailable.</p>
          <Link
            className="staff-link"
            href={`${staffPath}/${staffId}#working-hours`}
          >
            Try again
          </Link>
        </div>
      )}
    </section>
  );
}

function ScheduleList({
  entries,
  staffId,
  today,
}: {
  entries: StaffHoursEntry[];
  staffId: string;
  today: string;
}) {
  return (
    <ul className="staff-hours-list">
      {entries.map((entry) => (
        <li key={entry.id}>
          <div className="staff-identity">
            <strong>
              {scheduleWeekdays[entry.weekday - 1]} · {entry.startsAt}–
              {entry.endsAt}
            </strong>
            <span>
              {entry.effectiveFrom}{" "}
              {entry.effectiveTo ? `through ${entry.effectiveTo}` : "onward"} ·{" "}
              {labels[entry.state]}
            </span>
          </div>
          {(entry.canEnd || entry.canCancel) && (
            <ChangeStaffHours staffId={staffId} entry={entry} today={today} />
          )}
        </li>
      ))}
    </ul>
  );
}
