import { startCheckout } from "@/features/checkout/checkout-actions";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import {
  appointmentPath,
  bookingIdPattern,
  bookingSources,
  type BookedAppointment,
} from "@/features/appointments/booking";
import {
  calendarAccess,
  calendarPath,
  statusActions,
  statusLabels,
} from "@/features/appointments/calendar";
import { changeAppointmentStatus } from "@/features/appointments/status-actions";
import { reschedulePath } from "@/features/appointments/reschedule";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Appointment | Salon POS" };
export const instant = false;

const statusErrors = {
  session: "Couldn’t verify your session. Please try again.",
  permission: "Your role cannot make that status change.",
  invalid: "Enter a cancellation reason of up to 300 characters.",
  changed:
    "The appointment changed. Review its current status before trying again.",
  unavailable:
    "Couldn’t confirm the update. Review the current status before trying again.",
} as const;

export default async function Appointment({
  params,
  searchParams,
}: PageProps<"/workspace/appointments/[id]">) {
  const [access, { id }, query] = await Promise.all([
    calendarAccess(),
    params,
    searchParams,
  ]);
  if (!bookingIdPattern.test(id)) notFound();
  const path = `${appointmentPath}/${id}` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.canSeeAll) redirect("/workspace?notice=appointments-access");
  const response = await sessionApiRequest(
    `appointments/${id}`,
    access.request,
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    redirect("/workspace?notice=appointments-access");
  if (response?.status === 404) notFound();
  const booking = response?.ok
    ? ((await response.json().catch(() => null)) as BookedAppointment | null)
    : null;
  const canUpdate = access.session.capabilities.includes(
    "appointments:update-status",
  );
  const canCancel =
    access.session.capabilities.includes("appointments:cancel") &&
    (booking?.status === "BOOKED" || booking?.status === "ARRIVED");
  const next = booking && canUpdate ? statusActions[booking.status] : null;
  const canReschedule =
    booking?.status === "BOOKED" &&
    booking.services.length === 1 &&
    access.session.capabilities.includes("appointments:reschedule");
  const error =
    typeof query.status === "string" &&
    Object.hasOwn(statusErrors, query.status)
      ? statusErrors[query.status as keyof typeof statusErrors]
      : null;
  const historyTime =
    booking &&
    new Intl.DateTimeFormat("en-LK", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: booking.timezone,
    });

  return (
    <WorkspaceShell section="appointments" {...access.session}>
      <Link
        href={calendarPath({ date: booking?.services[0]?.date })}
        className="booking-link"
      >
        ← Appointment calendar
      </Link>
      <div className="workspace-heading">
        <h1>
          {booking?.status === "BOOKED" ? "Appointment booked" : "Appointment"}
        </h1>
      </div>
      {query.status === "updated" && booking && (
        <p className="workspace-notice" role="status">
          Appointment status updated.
        </p>
      )}
      {query.rescheduled === "1" && booking && (
        <p className="workspace-notice" role="status">
          Appointment rescheduled.
        </p>
      )}
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {query.alreadySaved === "1" && booking && (
        <p className="workspace-notice" role="status">
          This request already saved an appointment. Review its details below.
        </p>
      )}
      {booking ? (
        <div className="booking-content">
          <section
            className="workspace-panel workspace-editor booking-editor"
            aria-label="Appointment details"
          >
            <div className="booking-context">
              <div>
                <strong>{booking.customerName ?? "Walk-in"}</strong>
                <span>Customer</span>
              </div>
              <div>
                <strong>{bookingSources[booking.source]}</strong>
                <span>Booking source</span>
              </div>
              <div>
                <strong
                  className="calendar-status"
                  data-status={booking.status}
                >
                  {statusLabels[booking.status]}
                </strong>
                <span>Current status</span>
              </div>
            </div>
            <ul className="booking-services">
              {booking.services.map((service) => (
                <li
                  key={`${service.startsAt}-${service.staffName}-${service.serviceName}`}
                >
                  <strong>{service.serviceName}</strong>
                  <span>
                    {service.staffName} · {service.durationMinutes} min
                  </span>
                  <span>
                    {service.date} · {service.startsAt}–{service.endsAt} ·{" "}
                    {booking.timezone}
                  </span>
                </li>
              ))}
            </ul>
            {booking.notes && <p className="booking-notes">{booking.notes}</p>}
            {booking.status === "COMPLETED" &&
              access.session.capabilities.includes("checkout:draft") && (
                <form action={startCheckout.bind(null, id, true)}>
                  <button className="workspace-primary" type="submit">
                    Open checkout draft
                  </button>
                </form>
              )}
            {query.checkout === "unavailable" && (
              <p className="workspace-notice workspace-error" role="alert">
                Couldn’t open checkout for this appointment.
              </p>
            )}
            {canReschedule && (
              <Link
                href={reschedulePath(id, booking.services[0].date)}
                className="booking-link"
              >
                Reschedule appointment
              </Link>
            )}
            {next && (
              <form
                action={changeAppointmentStatus.bind(
                  null,
                  id,
                  booking.status,
                  next.status,
                )}
              >
                <button className="workspace-primary" type="submit">
                  {next.label}
                </button>
              </form>
            )}
            {canCancel && (
              <details
                className="calendar-cancellation"
                open={query.status === "invalid" || undefined}
              >
                <summary>Cancel appointment</summary>
                <form
                  action={changeAppointmentStatus.bind(
                    null,
                    id,
                    booking.status,
                    "CANCELLED",
                  )}
                >
                  <div className="workspace-field">
                    <label htmlFor="cancellation-reason">
                      Cancellation reason
                    </label>
                    <input
                      id="cancellation-reason"
                      name="reason"
                      type="text"
                      required
                      maxLength={300}
                    />
                  </div>
                  <button type="submit" className="workspace-sign-out">
                    Confirm cancellation
                  </button>
                </form>
              </details>
            )}
          </section>
          {historyTime && booking.history.length > 0 && (
            <section
              className="workspace-panel workspace-editor booking-editor"
              aria-labelledby="status-history"
            >
              <h2 id="status-history">Status history</h2>
              <ol className="booking-services">
                {booking.history.map((event) => (
                  <li key={event.toStatus}>
                    <strong>{statusLabels[event.toStatus]}</strong>
                    <span>
                      <time dateTime={event.occurredAt}>
                        {historyTime.format(new Date(event.occurredAt))}
                      </time>{" "}
                      · {event.changedBy}
                    </span>
                    {event.reason && <p>{event.reason}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {historyTime && booking.reschedules.length > 0 && (
            <section
              className="workspace-panel workspace-editor booking-editor"
              aria-labelledby="reschedule-history"
            >
              <h2 id="reschedule-history">Rescheduling history</h2>
              <ol className="booking-services">
                {booking.reschedules.map((event) => (
                  <li key={event.version}>
                    <strong>Appointment moved</strong>
                    <span>
                      <time dateTime={event.occurredAt}>
                        {historyTime.format(new Date(event.occurredAt))}
                      </time>{" "}
                      · {event.changedBy}
                    </span>
                    <p>
                      From {event.previous.staffName} · {event.previous.date} ·{" "}
                      {event.previous.startsAt}–{event.previous.endsAt}
                    </p>
                    <p>
                      To {event.next.staffName} · {event.next.date} ·{" "}
                      {event.next.startsAt}–{event.next.endsAt}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      ) : (
        <section className="workspace-panel workspace-editor">
          <p role="alert">Appointment details are temporarily unavailable.</p>
          <Link href={path} className="workspace-primary">
            Try again
          </Link>
        </section>
      )}
    </WorkspaceShell>
  );
}
