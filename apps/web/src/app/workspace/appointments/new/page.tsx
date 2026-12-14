import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import {
  appointmentAvailabilityAccess,
  availabilityPath,
  getAvailability,
} from "@/features/appointments/availability";
import {
  createAppointment,
  searchBookingCustomers,
} from "@/features/appointments/booking-actions";
import {
  appointmentPath,
  bookingCustomerSearch,
  bookingDraftCookie,
  bookingError,
  bookingIdPattern,
  bookingSources,
  bookingUrl,
  isBookingContext,
  type BookingDraft,
} from "@/features/appointments/booking";
import type {
  CustomerPage,
  CustomerSummary,
} from "@/features/customers/customers";
import { readWorkspaceState } from "@/features/workspace/browser-state";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Book appointment | Salon POS" };
export const instant = false;

export default async function NewAppointment({
  searchParams,
}: PageProps<"/workspace/appointments/new">) {
  const [access, query] = await Promise.all([
    appointmentAvailabilityAccess(),
    searchParams,
  ]);
  if (!access)
    return <WorkspaceUnavailable path="/workspace/appointments/new" />;
  if (!access.session.capabilities.includes("appointments:create"))
    redirect("/workspace?notice=availability-access");
  const { error: errorCode } = query;
  if (!isBookingContext(query)) redirect(availabilityPath);
  const { serviceId, staffId, date, startTime } = query;
  const context = { serviceId, staffId, date, startTime };
  const back = `${availabilityPath}?${new URLSearchParams({ date, serviceId })}`;
  const [found, search, stored] = await Promise.all([
    getAvailability(access.request, date, serviceId),
    readWorkspaceState<{ key: string; term: string }>(
      bookingCustomerSearch,
      access.session.csrfToken,
    ),
    errorCode
      ? readWorkspaceState<BookingDraft>(
          bookingDraftCookie,
          access.session.csrfToken,
        )
      : null,
  ]);
  const draft = stored?.key === bookingUrl(context) ? stored : null;
  if (errorCode === "save" && draft) {
    const previous = await sessionApiRequest(
      `appointments/requests/${draft.requestId}`,
      access.request,
    );
    const saved = previous?.ok ? await previous.json().catch(() => null) : null;
    if (typeof saved?.id === "string" && bookingIdPattern.test(saved.id))
      redirect(`${appointmentPath}/${saved.id}`);
  }
  const result = found.status === "ready" ? found.data : null;
  const staff = result?.staff.find((person) => person.id === staffId);
  const term = search?.key === bookingUrl(context) ? search.term : "";
  const customers =
    term && staff
      ? await sessionApiRequest(
          `customers?${new URLSearchParams({ status: "active", q: term })}`,
          access.request,
        )
      : null;
  const matches = customers?.ok
    ? ((await customers.json().catch(() => null)) as CustomerPage | null)
    : null;
  const customerOptions = matches?.items ?? [];
  if (
    draft?.customerId &&
    !customerOptions.some((customer) => customer.id === draft.customerId)
  ) {
    const response = await sessionApiRequest(
      `customers/${draft.customerId}`,
      access.request,
    );
    const selected = response?.ok
      ? ((await response.json().catch(() => null)) as CustomerSummary | null)
      : null;
    if (selected && !selected.archivedAt) customerOptions.unshift(selected);
  }
  const desiredStart = draft?.startTime ?? startTime;
  const validStart = staff?.windows.some(
    (window) =>
      desiredStart >= window.earliestStart &&
      desiredStart <= window.latestStart,
  );
  const error = bookingError(errorCode);

  return (
    <WorkspaceShell section="availability" {...access.session}>
      <Link href={back} className="booking-link">
        ← Appointment availability
      </Link>
      <div className="workspace-heading">
        <h1>Book appointment</h1>
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {result && staff ? (
        <div className="booking-content">
          <div className="workspace-panel booking-context">
            <div>
              <strong>{result.service.name}</strong>
              <span>{result.service.durationMinutes} minutes</span>
            </div>
            <div>
              <strong>{staff.displayName}</strong>
              <span>
                {date} · {result.timezone}
              </span>
            </div>
            <p>
              Start times:{" "}
              {staff.windows
                .map((window) =>
                  window.earliestStart === window.latestStart
                    ? window.earliestStart
                    : `${window.earliestStart}–${window.latestStart}`,
                )
                .join(", ")}
            </p>
          </div>
          <section
            className="workspace-panel booking-search"
            aria-labelledby="booking-customer-search"
          >
            <h2 id="booking-customer-search">Find a customer</h2>
            <form
              className="booking-search-form"
              action={searchBookingCustomers.bind(null, context)}
            >
              <div className="workspace-field">
                <label htmlFor="booking-query">Search by name or phone</label>
                <input
                  id="booking-query"
                  name="q"
                  type="search"
                  maxLength={80}
                  defaultValue={term}
                  autoComplete="off"
                  key={term}
                />
              </div>
              <button type="submit" className="workspace-sign-out">
                Search
              </button>
              {term && (
                <button
                  type="submit"
                  name="clear"
                  value="1"
                  className="booking-link"
                >
                  Clear search
                </button>
              )}
            </form>
            {term && (
              <p className="booking-help" role="status">
                {matches
                  ? customerOptions.length
                    ? matches.hasNext
                      ? "Refine the search to find more specific matches."
                      : "Select a matching customer below."
                    : "No customers match your search."
                  : "Customer search is temporarily unavailable."}
              </p>
            )}
          </section>
          <form
            className="workspace-panel workspace-editor booking-editor"
            action={createAppointment.bind(
              null,
              context,
              result.service.durationMinutes,
              draft?.requestId ?? randomUUID(),
            )}
          >
            <div className="booking-fields">
              <div className="workspace-field">
                <label htmlFor="booking-start">Start time</label>
                <input
                  id="booking-start"
                  name="startTime"
                  type="time"
                  defaultValue={validStart ? desiredStart : ""}
                  required
                />
              </div>
              <div className="workspace-field">
                <label htmlFor="booking-source">Booking source</label>
                <select
                  id="booking-source"
                  name="source"
                  defaultValue={draft?.source ?? "WALK_IN"}
                >
                  {Object.entries(bookingSources).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="workspace-field">
              <label htmlFor="booking-customer">Customer</label>
              <select
                id="booking-customer"
                name="customerId"
                defaultValue={draft?.customerId ?? ""}
              >
                <option value="">Walk-in without a customer record</option>
                {customerOptions.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.displayName}
                    {customer.phone ? ` · ${customer.phone}` : ""}
                  </option>
                ))}
              </select>
              <span className="booking-help">
                Select a customer for phone, online, and WhatsApp bookings.
              </span>
            </div>
            <div className="workspace-field">
              <label htmlFor="booking-notes">
                Notes <span>(optional)</span>
              </label>
              <textarea
                id="booking-notes"
                name="notes"
                maxLength={500}
                rows={3}
                defaultValue={draft?.notes}
              />
            </div>
            <button type="submit" className="workspace-primary">
              Save appointment
            </button>
          </form>
        </div>
      ) : (
        <div className="workspace-panel workspace-editor">
          <p role="alert">
            {found.status === "unavailable"
              ? "Appointment availability is temporarily unavailable."
              : "This staff member has no available start times for the selected service and date."}
          </p>
          <Link href={back} className="workspace-primary">
            Check availability
          </Link>
        </div>
      )}
    </WorkspaceShell>
  );
}
