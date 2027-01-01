import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { staffIdPattern, staffPath } from "@/features/staff/staff";
import { staffAccess, readStaff } from "@/features/staff/staff-access";
import { sessionApiRequest } from "@/features/auth/session";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const instant = false;
type Day = {
  day: string;
  kind: "OPEN" | "WORK" | "HALF" | "LEAVE";
  start: string | null;
  end: string | null;
};
type Register = {
  displayName: string;
  archivedAt: string | null;
  today: string;
  revision: number;
  closed: boolean;
  open: string[];
  rows: Day[];
};
const labels = {
  OPEN: "Missing checkout",
  WORK: "Worked",
  HALF: "Half-day",
  LEAVE: "Leave",
};
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Colombo",
  hour: "2-digit",
  minute: "2-digit",
});
function description(row: Day) {
  return (
    labels[row.kind] +
    (row.start ? " · " + clock.format(new Date(row.start)) : "") +
    (row.end ? " – " + clock.format(new Date(row.end)) : "")
  );
}
async function save(
  id: string,
  date: string,
  revision: number,
  requestId: string,
  form: FormData,
) {
  "use server";
  const access = await staffAccess();
  if (!access?.request.origin || !staffIdPattern.test(id)) redirect(staffPath);
  const response = await sessionApiRequest(
    `staff/${id}/attendance`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        requestId,
        date,
        revision,
        action: form.get("action"),
        reason: form.get("reason"),
        start: form.get("start"),
        end: form.get("end"),
        confirmed: form.has("confirmed"),
      }),
    },
  );
  redirect(
    staffPath +
      "/" +
      id +
      "/attendance?date=" +
      encodeURIComponent(date) +
      "&result=" +
      (response?.ok
        ? "saved"
        : response?.status === 400
          ? "invalid"
          : "review"),
  );
}

export default async function Attendance({
  params,
  searchParams,
}: PageProps<"/workspace/staff/[id]/attendance">) {
  const [{ id }, query, access] = await Promise.all([
    params,
    searchParams,
    staffAccess(),
  ]);
  if (!staffIdPattern.test(id)) notFound();
  const profile = staffPath + "/" + id,
    path = profile + "/attendance";
  if (!access) return <WorkspaceUnavailable path={staffPath} />;
  const selected =
    typeof query.date === "string" && /^20\d\d-\d\d-\d\d$/.test(query.date)
      ? query.date
      : "";
  const result = await readStaff<Register>(
    `staff/${id}/attendance${selected ? "?date=" + selected : ""}`,
    access.request,
  );
  if (result.status === "missing") notFound();
  if (result.status !== "ready")
    return <WorkspaceUnavailable path={staffPath} />;
  const { displayName, archivedAt, today, revision, closed, open, rows } =
    result.data;
  const day = selected || today,
    current = rows.find((r) => r.day === day),
    month = day.slice(0, 7);
  const submit = () => save.bind(null, id, day, revision, randomUUID());
  const reason = (
    <label className="workspace-field">
      Reason for entry or correction
      <input
        name="reason"
        required
        maxLength={300}
        placeholder="Keep medical details private"
      />
    </label>
  );
  return (
    <WorkspaceShell section="staff" {...access.session}>
      <Link href={profile} className="staff-link staff-back">
        ← {displayName}
      </Link>
      <div className="workspace-heading">
        <div>
          <h1>Attendance and leave</h1>
          <p>{displayName} · Colombo time</p>
        </div>
      </div>
      {query.result && (
        <p role="status" className="workspace-notice">
          {query.result === "saved"
            ? "Attendance saved."
            : query.result === "invalid"
              ? "Check the reason and times. Work must end after it starts on the same day, by now."
              : "Could not confirm the change. Review the latest register and any missing checkout."}
        </p>
      )}
      {open
        .filter((d) => d !== today)
        .map((d) => (
          <p className="workspace-notice" key={d}>
            <Link className="staff-link" href={path + "?date=" + d}>
              Resolve missing checkout · {d}
            </Link>
          </p>
        ))}
      <div className="staff-profile">
        <section className="workspace-panel workspace-editor">
          <form className="care-fields" action={path}>
            <label className="workspace-field">
              Register date
              <input
                name="date"
                type="date"
                required
                min="2000-01-01"
                max="2099-12-31"
                defaultValue={day}
                key={day}
              />
            </label>
            <button className="workspace-primary">View day</button>
            <Link className="staff-link" href={path}>
              Today
            </Link>
          </form>
          <h2>{day}</h2>
          <p>
            {current ? description(current) : "No entry"}
            {closed ? " · Month closed" : ""}
          </p>
          {!closed && (
            <>
              {day === today &&
                !archivedAt &&
                (current?.kind === "OPEN" || (!current && !open.length)) && (
                  <form action={submit()}>
                    <button
                      className="workspace-primary"
                      name="action"
                      value={current ? "OUT" : "IN"}
                    >
                      {current ? "Check out now" : "Check in now"}
                    </button>
                  </form>
                )}
              <details key={day + revision}>
                <summary>Record leave or correct attendance</summary>
                <form className="care-fields" action={submit()}>
                  <label className="workspace-field">
                    Entry
                    <select name="action" required defaultValue="">
                      <option value="" disabled>
                        Choose an entry
                      </option>
                      {!current && <option value="LEAVE">Leave</option>}
                      {day <= today && (
                        <>
                          <option value="WORK">Worked</option>
                          <option value="HALF">Half-day worked</option>
                        </>
                      )}
                      {current && (
                        <option value="CLEAR">Clear this entry</option>
                      )}
                    </select>
                  </label>
                  {day <= today && (
                    <>
                      <p>
                        Enter both times for worked days and half-days. Saving
                        replaces this day’s entry.
                      </p>
                      <label className="workspace-field">
                        Start
                        <input
                          type="time"
                          name="start"
                          defaultValue={
                            current?.start
                              ? clock.format(new Date(current.start))
                              : ""
                          }
                        />
                      </label>
                      <label className="workspace-field">
                        End
                        <input
                          type="time"
                          name="end"
                          defaultValue={
                            current?.end
                              ? clock.format(new Date(current.end))
                              : ""
                          }
                        />
                      </label>
                    </>
                  )}
                  {reason}
                  <button className="workspace-primary">Save entry</button>
                </form>
              </details>
            </>
          )}
        </section>
        <section className="workspace-panel workspace-editor">
          <h2>
            {month} · {closed ? "Closed" : "Register"}
          </h2>
          <p>
            {rows.filter((r) => r.kind === "WORK").length} worked ·{" "}
            {rows.filter((r) => r.kind === "HALF").length} half-days ·{" "}
            {rows.filter((r) => r.kind === "LEAVE").length} leave
          </p>
          {rows.map((r) => (
            <p key={r.day}>
              <Link href={path + "?date=" + r.day} className="staff-link">
                {r.day} · {description(r)}
              </Link>
            </p>
          ))}
          {!closed &&
            month < today.slice(0, 7) &&
            !rows.some((r) => r.kind === "OPEN") && (
              <details>
                <summary>Close reviewed month</summary>
                <form className="care-fields" action={submit()}>
                  {reason}
                  <label className="care-consent">
                    <input type="checkbox" required name="confirmed" />{" "}
                    Permanently lock all days in {month} for {displayName},
                    including blank days.
                  </label>
                  <button
                    className="workspace-primary"
                    name="action"
                    value="CLOSED"
                  >
                    Close month
                  </button>
                </form>
              </details>
            )}
        </section>
      </div>
    </WorkspaceShell>
  );
}
