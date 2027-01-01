import Link from "next/link";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import {
  calendarPath,
  statusLabels,
  type Calendar,
  type calendarAccess,
} from "@/features/appointments/calendar";
import {
  getAvailabilityOptions,
  getAvailability,
  type Availability,
} from "@/features/appointments/availability";
import { bookingUrl, appointmentPath } from "@/features/appointments/booking";
import {
  rescheduleMessage,
  reschedulePath,
} from "@/features/appointments/reschedule";
import { GridMove } from "./grid-move";

type Props = {
  calendar: Calendar;
  access: NonNullable<Awaited<ReturnType<typeof calendarAccess>>>;
  staffId?: string;
  serviceId?: string;
  move?: string;
};
type MoveData = Availability & {
  current: {
    version: number;
    staffName: string;
    date: string;
    startsAt: string;
  };
};
function starts(windows: Availability["staff"][number]["windows"]) {
  const times = new Set<string>();
  for (const { earliestStart, latestStart } of windows) {
    times.add(earliestStart);
    times.add(latestStart);
    const [h, m] = earliestStart.split(":").map(Number);
    for (let n = Math.ceil((60 * h + m) / 30) * 30; n < 1440; n += 30) {
      const time =
        String(Math.floor(n / 60)).padStart(2, "0") +
        ":" +
        String(n % 60).padStart(2, "0");
      if (time > latestStart) break;
      times.add(time);
    }
  }
  return times;
}
export async function StylistGrid({
  calendar,
  access,
  staffId,
  serviceId,
  move,
}: Props) {
  const { date } = calendar;
  const { request, session } = access;
  const path = calendarPath({ date, staffId, grid: true });
  const options = move ? null : await getAvailabilityOptions(request);
  const services = options?.status === "ready" ? options.data.services : [];
  const selected = services.find((s) => s.id === serviceId) ?? services[0];
  let data: Availability | undefined;
  let current: MoveData["current"] | undefined;
  let error: string | undefined;
  if (move) {
    const response = await sessionApiRequest(
      `appointments/${move}/reschedule?date=${date}`,
      request,
    );
    if (response?.status === 401) redirect("/login?reason=expired");
    const result = await response?.json().catch(() => null);
    if (response?.ok && result?.current) {
      data = result;
      current = result.current;
    } else
      error =
        rescheduleMessage(result?.code) ??
        "Could not load this booking. Check its details before moving it.";
  } else if (options?.status !== "ready")
    error = "Service availability is temporarily unavailable.";
  else if (!selected) error = "Add an active service to see open times.";
  else if (date < options.data.date)
    error = "Open times are available for today and future dates.";
  else {
    const result = await getAvailability(request, date, selected.id);
    if (result.status === "ready") data = result.data;
    else
      error =
        result.status === "invalid"
          ? result.error
          : "Availability is temporarily unavailable.";
  }
  const staff = calendar.staff.filter(
    (person) => !staffId || person.id === staffId,
  );
  const rows = new Set(calendar.items.map((item) => item.startsAt));
  const columns = staff.map((person) => {
    const windows = data?.staff.find((s) => s.id === person.id)?.windows ?? [];
    starts(windows).forEach((t) => rows.add(t));
    const bookings = Object.groupBy(
      calendar.items.filter((item) => item.staff.id === person.id),
      (item) => item.startsAt,
    );
    return { person, windows, bookings };
  });
  const table = rows.size > 0 && (
    <div
      className="grid-scroll"
      tabIndex={0}
      role="region"
      aria-label="Stylist schedule"
    >
      <table className="day-grid">
        <thead>
          <tr>
            <th scope="col">Start</th>
            {staff.map((s) => (
              <th key={s.id} scope="col">
                {s.displayName}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...rows].sort().map((time) => (
            <tr key={time}>
              <th scope="row">{time}</th>
              {columns.map(({ person, windows, bookings }) => (
                <td key={person.id}>
                  {bookings[time]?.map((item) => (
                    <div
                      className="grid-booking"
                      data-status={item.status}
                      key={item.id}
                    >
                      <Link
                        href={appointmentPath + "/" + item.appointmentId}
                        prefetch={false}
                      >
                        {item.serviceName} · {item.startsAt}–{item.endsAt}
                      </Link>
                      <span>
                        {item.customerName ?? "Walk-in"} ·{" "}
                        {statusLabels[item.status]}
                      </span>
                      {!move &&
                        item.status === "BOOKED" &&
                        session.capabilities.includes(
                          "appointments:reschedule",
                        ) && (
                          <Link
                            className="booking-link"
                            prefetch={false}
                            href={calendarPath({
                              date,
                              grid: true,
                              move: item.appointmentId,
                            })}
                          >
                            Move
                          </Link>
                        )}
                    </div>
                  ))}
                  {windows.some(
                    (w) => w.earliestStart <= time && time <= w.latestStart,
                  ) &&
                    (move ? (
                      <button
                        type="button"
                        className="grid-slot"
                        data-slot={time}
                        data-staff={person.id}
                        data-name={person.displayName}
                        aria-label={`Move to ${person.displayName} at ${time}`}
                      >
                        Open · {time}
                      </button>
                    ) : (
                      data &&
                      session.capabilities.includes("appointments:create") && (
                        <Link
                          className="grid-slot"
                          prefetch={false}
                          href={bookingUrl({
                            date,
                            serviceId: data.service.id,
                            staffId: person.id,
                            startTime: time,
                          })}
                          aria-label={`Book ${person.displayName} at ${time}`}
                        >
                          Open · {time}
                        </Link>
                      )
                    ))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <section className="workspace-panel stylist-grid">
      {move ? (
        <nav className="calendar-nav">
          <Link href={path} className="booking-link">
            Exit move
          </Link>
          <Link href={reschedulePath(move, date)} className="booking-link">
            Choose an exact minute
          </Link>
        </nav>
      ) : (
        services.length > 0 && (
          <form className="calendar-filters" action={appointmentPath}>
            <input type="hidden" name="view" value="grid" />
            <input type="hidden" name="date" value={date} />
            {staffId && <input type="hidden" name="staffId" value={staffId} />}
            <div className="workspace-field">
              <label htmlFor="grid-service">Show openings for</label>
              <select
                id="grid-service"
                name="serviceId"
                defaultValue={selected?.id}
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.durationMinutes} min
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="workspace-primary">
              Show times
            </button>
          </form>
        )
      )}
      {error ? (
        <p role="status">{error}</p>
      ) : !columns.some((c) => c.windows.length) ? (
        <p role="status">
          {data?.status === "closed"
            ? "The salon is closed."
            : data?.status === "hours_unset"
              ? "Set salon opening hours to show availability."
              : "No matching openings for this day and staff selection."}
        </p>
      ) : (
        <p>
          Open times fit {data?.service.name} ({data?.service.durationMinutes}{" "}
          min). Times include half-hour starts and window boundaries. Blank
          cells are unavailable.
        </p>
      )}
      {move && current ? (
        <GridMove
          key={move + date + current.version}
          id={move}
          version={current.version}
          date={date}
          description={`${data?.service.name} · ${current.staffName} · ${current.date} at ${current.startsAt}`}
        >
          {table}
        </GridMove>
      ) : (
        table
      )}
    </section>
  );
}
