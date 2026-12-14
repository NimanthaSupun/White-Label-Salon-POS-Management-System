import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import type { Availability } from "@/features/appointments/availability";
import {
  appointmentPath,
  bookingIdPattern,
} from "@/features/appointments/booking";
import { calendarAccess } from "@/features/appointments/calendar";
import {
  rescheduleMessage,
  reschedulePath,
} from "@/features/appointments/reschedule";
import { rescheduleAppointment } from "@/features/appointments/reschedule-actions";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = {
  title: "Reschedule appointment | Salon POS",
};
export const instant = false;

type RescheduleAvailability = Availability & {
  current: {
    version: number;
    staffId: string;
    staffName: string;
    date: string;
    startsAt: string;
    endsAt: string;
  };
};

const emptyMessages = {
  hours_unset: "Set salon opening hours before rescheduling.",
  closed: "The salon is closed on this date.",
  no_qualified_staff: "No staff member is available for this service.",
  no_windows: "No staff member has enough time on this date. Try another day.",
};

export default async function Reschedule({
  params,
  searchParams,
}: PageProps<"/workspace/appointments/[id]/reschedule">) {
  const [access, { id }, query] = await Promise.all([
    calendarAccess(),
    params,
    searchParams,
  ]);
  if (!bookingIdPattern.test(id)) notFound();
  const path = `${appointmentPath}/${id}/reschedule` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.session.capabilities.includes("appointments:reschedule"))
    redirect("/workspace?notice=appointments-access");
  const date = typeof query.date === "string" ? query.date : undefined;
  const response = await sessionApiRequest(
    `appointments/${id}/reschedule${date ? `?${new URLSearchParams({ date })}` : ""}`,
    access.request,
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    redirect("/workspace?notice=appointments-access");
  if (response?.status === 404) notFound();
  const body = await response?.json().catch(() => null);
  const data = response?.ok ? (body as RescheduleAvailability | null) : null;
  const error = data
    ? rescheduleMessage(query.error)
    : (rescheduleMessage(body?.code) ??
      "Couldn’t load times for this appointment. Try again.");

  return (
    <WorkspaceShell section="appointments" {...access.session}>
      <Link href={`${appointmentPath}/${id}`} className="booking-link">
        ← Appointment details
      </Link>
      <div className="workspace-heading">
        <h1>Reschedule appointment</h1>
      </div>
      <div className="booking-content">
        {data && (
          <div className="workspace-panel booking-context">
            <div>
              <strong>{data.service.name}</strong>
              <span>{data.service.durationMinutes} minutes</span>
            </div>
            <div>
              <strong>Current appointment</strong>
              <span>
                {data.current.staffName} · {data.current.date} ·{" "}
                {data.current.startsAt}–{data.current.endsAt}
              </span>
              <span>{data.timezone}</span>
            </div>
          </div>
        )}
        {error && (
          <p className="workspace-notice workspace-error" role="alert">
            {error}
          </p>
        )}
        {(data || response?.status !== 409) && (
          <form
            className="workspace-panel calendar-filters booking-context"
            action={path}
            method="get"
          >
            <div className="workspace-field">
              <label htmlFor="reschedule-date">New date</label>
              <input
                id="reschedule-date"
                type="date"
                name="date"
                defaultValue={data?.date ?? date ?? ""}
                required
              />
            </div>
            <button type="submit" className="workspace-primary">
              Find times
            </button>
            <Link href={reschedulePath(id)} className="booking-link">
              Today
            </Link>
          </form>
        )}
        {data &&
          (data.status === "available" ? (
            <div className="calendar-results reschedule-results">
              {data.staff.map((person) => (
                <section
                  key={person.id}
                  className="workspace-panel calendar-group"
                  aria-label={person.displayName}
                >
                  <h2>{person.displayName}</h2>
                  {person.windows.map((window) => {
                    const startInput = `reschedule-${person.id}-${window.earliestStart.replace(":", "")}`;
                    return (
                      <form
                        key={window.earliestStart}
                        className="calendar-filters reschedule-slot"
                        action={rescheduleAppointment.bind(
                          null,
                          id,
                          data.date,
                          person.id,
                          data.current.version,
                        )}
                      >
                        <div className="workspace-field">
                          <label htmlFor={startInput}>
                            {window.earliestStart === window.latestStart
                              ? "Start time"
                              : `Start time from ${window.earliestStart} to ${window.latestStart}`}
                          </label>
                          <input
                            id={startInput}
                            type="time"
                            name="startTime"
                            defaultValue={window.earliestStart}
                            min={window.earliestStart}
                            max={window.latestStart}
                            required
                          />
                        </div>
                        <button type="submit" className="workspace-primary">
                          Confirm new time
                        </button>
                      </form>
                    );
                  })}
                </section>
              ))}
            </div>
          ) : (
            <p className="workspace-panel booking-context">
              {emptyMessages[data.status]}
            </p>
          ))}
      </div>
    </WorkspaceShell>
  );
}
