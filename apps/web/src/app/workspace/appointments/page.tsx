import { StylistGrid } from "./stylist-grid";
import { EmptyState } from "@/features/workspace/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import { availabilityPath } from "@/features/appointments/availability";
import {
  appointmentPath,
  bookingIdPattern,
} from "@/features/appointments/booking";
import {
  calendarAccess,
  calendarPath,
  getCalendar,
  shiftCalendarDate,
  statusLabels,
} from "@/features/appointments/calendar";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Appointment calendar | Salon POS" };
export const instant = false;

const displayDate = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "full",
  timeZone: "UTC",
});

export default async function AppointmentCalendar({
  searchParams,
}: PageProps<"/workspace/appointments">) {
  const [access, query] = await Promise.all([calendarAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={appointmentPath} />;

  const date = typeof query.date === "string" ? query.date : undefined;
  const staffId =
    access.canSeeAll &&
    typeof query.staffId === "string" &&
    bookingIdPattern.test(query.staffId)
      ? query.staffId
      : undefined;
  const page = typeof query.page === "string" ? query.page : undefined;
  const canGrid =
    access.canSeeAll &&
    access.session.capabilities.includes("appointments:availability");
  const grid = canGrid && query.view === "grid";
  const move =
    grid &&
    access.session.capabilities.includes("appointments:reschedule") &&
    typeof query.move === "string" &&
    bookingIdPattern.test(query.move)
      ? query.move
      : undefined;
  const serviceId =
    typeof query.serviceId === "string" &&
    bookingIdPattern.test(query.serviceId)
      ? query.serviceId
      : undefined;
  const view = { grid, move, serviceId, staffId };
  const result = await getCalendar(access, {
    date,
    staffId,
    page: grid ? undefined : page,
    grid,
  });
  const calendar = result.status === "ready" ? result.data : null;
  const selectedDay = calendar?.date ?? date;
  const previous = calendar && shiftCalendarDate(calendar.date, -1);
  const next = calendar && shiftCalendarDate(calendar.date, 1);
  const groups = Object.groupBy(calendar?.items ?? [], (item) => item.staff.id);
  const staffOptions = calendar?.staff ?? [];

  return (
    <WorkspaceShell section="appointments" {...access.session}>
      <div className="workspace-heading calendar-heading">
        <div>
          <h1>
            {access.canSeeAll ? "Appointment calendar" : "My appointments"}
          </h1>
          {calendar && (
            <p>
              {displayDate.format(new Date(`${calendar.date}T00:00:00Z`))} ·{" "}
              {calendar.timezone}
            </p>
          )}
        </div>
        {access.session.capabilities.includes("appointments:create") && (
          <Link
            href={`${availabilityPath}${selectedDay ? `?date=${encodeURIComponent(selectedDay)}` : ""}`}
            className="workspace-primary"
          >
            Book appointment
          </Link>
        )}
      </div>
      {canGrid && (
        <nav className="calendar-switch" aria-label="Calendar layout">
          <Link
            aria-current={!grid ? "page" : undefined}
            href={calendarPath({ date: selectedDay, staffId })}
          >
            Agenda
          </Link>
          <Link
            aria-current={grid ? "page" : undefined}
            href={calendarPath({ date: selectedDay, staffId, grid: true })}
          >
            Stylist grid
          </Link>
        </nav>
      )}
      <form
        className="workspace-panel calendar-filters"
        action={appointmentPath}
        method="get"
      >
        {grid && <input type="hidden" name="view" value="grid" />}
        {move ? (
          <input type="hidden" name="move" value={move} />
        ) : (
          grid &&
          serviceId && (
            <input type="hidden" name="serviceId" value={serviceId} />
          )
        )}
        <div className="workspace-field">
          <label htmlFor="calendar-date">Appointment date</label>
          <input
            id="calendar-date"
            name="date"
            type="date"
            required
            defaultValue={selectedDay ?? ""}
          />
        </div>
        {access.canSeeAll && staffOptions.length > 0 && (
          <div className="workspace-field">
            <label htmlFor="calendar-staff">Staff member</label>
            <select
              id="calendar-staff"
              name="staffId"
              defaultValue={staffId ?? ""}
            >
              <option value="">All staff</option>
              {staffOptions.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.displayName}
                </option>
              ))}
            </select>
          </div>
        )}
        <button type="submit" className="workspace-primary">
          View day
        </button>
      </form>
      <nav aria-label="Calendar days" className="calendar-nav">
        {previous && (
          <Link
            className="booking-link"
            href={calendarPath({ date: previous, ...view })}
          >
            ← Previous day
          </Link>
        )}
        <Link className="booking-link" href={calendarPath(view)}>
          Today
        </Link>
        {next && (
          <Link
            className="booking-link"
            href={calendarPath({ date: next, ...view })}
          >
            Next day →
          </Link>
        )}
      </nav>
      {result.status === "invalid" && (
        <p className="workspace-notice workspace-error" role="alert">
          Choose a valid date or calendar page.
        </p>
      )}
      {result.status === "unavailable" && (
        <p className="workspace-notice workspace-error" role="alert">
          The calendar is temporarily unavailable. Try again.
        </p>
      )}
      {calendar &&
        grid &&
        (calendar.hasNext ? (
          <p role="alert">
            More than 500 services. Filter by staff or use the agenda to see all
            pages.
          </p>
        ) : (
          <StylistGrid
            calendar={calendar}
            access={access}
            move={move}
            staffId={staffId}
            serviceId={serviceId}
          />
        ))}
      {calendar && !grid && (
        <div className="calendar-results">
          {!calendar.items.length && (
            <div className="workspace-panel">
              <EmptyState kind="appointments">
                {calendar.page > 1
                  ? "No appointments on this page."
                  : "No appointments scheduled for this day."}
              </EmptyState>
            </div>
          )}
          {Object.values(groups).map(
            (items) =>
              items && (
                <section
                  key={items[0].staff.id}
                  className="workspace-panel calendar-group"
                  aria-label={items[0].staff.displayName}
                >
                  <h2>{items[0].staff.displayName}</h2>
                  <ul className="calendar-entries">
                    {items.map((item) => (
                      <li key={item.id} className="calendar-entry">
                        <span className="calendar-time">
                          {item.startsAt}–{item.endsAt}
                        </span>
                        <div>
                          <strong>{item.serviceName}</strong>
                          {access.canSeeAll && (
                            <p>{item.customerName ?? "Walk-in"}</p>
                          )}
                        </div>
                        <span
                          className="calendar-status"
                          data-status={item.status}
                        >
                          {statusLabels[item.status]}
                        </span>
                        {item.appointmentId && (
                          <Link
                            className="booking-link"
                            href={`${appointmentPath}/${item.appointmentId}`}
                            aria-label={`View ${item.serviceName} at ${item.startsAt}`}
                          >
                            View appointment
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ),
          )}
          {(calendar.page > 1 || calendar.hasNext) && (
            <nav className="calendar-nav" aria-label="Calendar pages">
              {calendar.page > 1 && (
                <Link
                  className="booking-link"
                  href={calendarPath({
                    date: selectedDay,
                    staffId,
                    page: calendar.page - 1,
                  })}
                >
                  ← Previous page
                </Link>
              )}
              <span>Page {calendar.page}</span>
              {calendar.hasNext && (
                <Link
                  className="booking-link"
                  href={calendarPath({
                    date: selectedDay,
                    staffId,
                    page: calendar.page + 1,
                  })}
                >
                  Next page →
                </Link>
              )}
            </nav>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}
