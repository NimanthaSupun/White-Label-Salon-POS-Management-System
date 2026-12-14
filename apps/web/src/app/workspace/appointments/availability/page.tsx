import type { Metadata } from "next";
import Link from "next/link";
import {
  appointmentAvailabilityAccess,
  availabilityPath,
  getAvailability,
  getAvailabilityOptions,
  type Availability,
} from "@/features/appointments/availability";
import { bookingUrl } from "@/features/appointments/booking";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";
import "./availability.css";

export const metadata: Metadata = {
  title: "Appointment availability | Salon POS",
};
export const instant = false;

export default async function AppointmentAvailability({
  searchParams,
}: PageProps<"/workspace/appointments/availability">) {
  const [access, params] = await Promise.all([
    appointmentAvailabilityAccess(),
    searchParams,
  ]);
  if (!access) return <WorkspaceUnavailable path={availabilityPath} />;
  const selectedDate = typeof params.date === "string" ? params.date : "";
  const serviceId =
    typeof params.serviceId === "string" ? params.serviceId : "";
  const searched = params.date !== undefined || params.serviceId !== undefined;
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(serviceId);
  const [options, result] = await Promise.all([
    getAvailabilityOptions(access.request),
    valid ? getAvailability(access.request, selectedDate, serviceId) : null,
  ]);

  return (
    <WorkspaceShell section="availability" {...access.session}>
      <div className="workspace-heading">
        <h1>Appointment availability</h1>
        <p>
          Find start times based on salon hours, staff schedules, and existing
          appointments.
        </p>
      </div>
      {options.status !== "ready" ? (
        <section className="workspace-panel workspace-editor">
          <p role="alert">Availability is temporarily unavailable.</p>
          <Link href={availabilityPath} className="workspace-primary">
            Try again
          </Link>
        </section>
      ) : !options.data.services.length ? (
        <section className="workspace-panel workspace-editor">
          <p>No active services are available to check.</p>
          <Link href="/workspace/catalog" className="workspace-primary">
            View service catalog
          </Link>
        </section>
      ) : (
        <div className="availability-content">
          <form
            action={availabilityPath}
            method="get"
            className="workspace-panel availability-form"
          >
            <div className="workspace-field">
              <label htmlFor="availability-service">Service</label>
              <select
                id="availability-service"
                name="serviceId"
                defaultValue={
                  options.data.services.some(
                    (service) => service.id === serviceId,
                  )
                    ? serviceId
                    : ""
                }
                required
                key={serviceId}
              >
                <option value="">Choose a service</option>
                {options.data.services.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.name} · {service.code} · {service.durationMinutes}{" "}
                    min
                  </option>
                ))}
              </select>
            </div>
            <div className="workspace-field">
              <label htmlFor="availability-date">Date</label>
              <input
                type="date"
                id="availability-date"
                name="date"
                min={options.data.date}
                max="9999-12-31"
                defaultValue={valid ? selectedDate : options.data.date}
                key={selectedDate}
                required
              />
            </div>
            <button className="workspace-primary" type="submit">
              Check availability
            </button>
          </form>
          {searched && !valid && (
            <p className="workspace-notice workspace-error" role="alert">
              Choose a valid date and service.
            </p>
          )}
          {result?.status === "unavailable" && (
            <p className="workspace-notice workspace-error" role="alert">
              Availability is temporarily unavailable. Please try again.
            </p>
          )}
          {result?.status === "invalid" && (
            <p className="workspace-notice workspace-error" role="alert">
              {result.error}
            </p>
          )}
          {result?.status === "ready" && (
            <AvailabilityResults
              data={result.data}
              canEditHours={access.session.capabilities.includes(
                "settings:write",
              )}
              canBook={access.session.capabilities.includes(
                "appointments:create",
              )}
            />
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}

const emptyMessages = {
  hours_unset: "Salon opening hours haven’t been set yet.",
  closed: "The salon is closed on this date.",
  no_qualified_staff:
    "No staff members are eligible to take bookings for this service.",
  no_windows:
    "No eligible staff member has enough working time for this service on this date.",
};

function describeDate(date: string) {
  return new Intl.DateTimeFormat("en-LK", {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00.000Z`));
}

function AvailabilityResults({
  data,
  canEditHours,
  canBook,
}: {
  data: Availability;
  canEditHours: boolean;
  canBook: boolean;
}) {
  return (
    <section
      className="workspace-panel availability-results"
      aria-labelledby="availability-results"
    >
      <div>
        <h2 id="availability-results">{data.service.name}</h2>
        <p>
          {describeDate(data.date)} · {data.service.durationMinutes} min ·{" "}
          {data.timezone}
        </p>
      </div>
      {data.status === "available" ? (
        <ul className="availability-staff">
          {data.staff.map((person) => (
            <li key={person.id}>
              <h3>{person.displayName}</h3>
              <ul className="availability-windows">
                {person.windows.map(
                  ({ earliestStart, latestStart, endsBy }) => (
                    <li key={earliestStart}>
                      <strong>
                        {earliestStart === latestStart
                          ? earliestStart
                          : `${earliestStart}–${latestStart}`}
                      </strong>
                      <span>Start time · Finish by {endsBy}</span>
                      {canBook && (
                        <Link
                          className="booking-link"
                          href={bookingUrl({
                            serviceId: data.service.id,
                            staffId: person.id,
                            date: data.date,
                            startTime: earliestStart,
                          })}
                          aria-label={`Book with ${person.displayName} from ${earliestStart}`}
                        >
                          Book
                        </Link>
                      )}
                    </li>
                  ),
                )}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p role="status">{emptyMessages[data.status]}</p>
          {data.status === "hours_unset" && canEditHours && (
            <Link
              href="/workspace/settings/hours"
              className="workspace-primary"
            >
              Set opening hours
            </Link>
          )}
        </>
      )}
    </section>
  );
}
