import "server-only";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import { appointmentPath } from "./booking";

export const statusLabels = {
  BOOKED: "Booked",
  ARRIVED: "Arrived",
  IN_SERVICE: "In service",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
} as const;
export type AppointmentStatus = keyof typeof statusLabels;

export const statusActions = {
  BOOKED: { status: "ARRIVED", label: "Mark arrived" },
  ARRIVED: { status: "IN_SERVICE", label: "Start service" },
  IN_SERVICE: { status: "COMPLETED", label: "Complete service" },
  COMPLETED: null,
  CANCELLED: null,
} as const;

type CalendarStaff = { id: string; displayName: string };
type CalendarItem = {
  id: string;
  appointmentId?: string;
  customerName?: string | null;
  serviceName: string;
  staff: CalendarStaff;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
};
export type Calendar = {
  date: string;
  timezone: string;
  staff: CalendarStaff[];
  items: CalendarItem[];
  page: number;
  hasNext: boolean;
};
type Filters = {
  grid?: boolean;
  serviceId?: string;
  move?: string;
  date?: string;
  staffId?: string;
  page?: string | number;
};

function calendarParams({ date, staffId, page, grid }: Filters) {
  const query = new URLSearchParams();
  if (grid) query.set("view", "grid");
  if (date) query.set("date", date);
  if (staffId) query.set("staffId", staffId);
  if (page && String(page) !== "1") query.set("page", String(page));
  return query.toString();
}

export function calendarPath(filters: Filters) {
  const params = new URLSearchParams(calendarParams(filters));
  if (filters.grid && filters.move) params.set("move", filters.move);
  else if (filters.grid && filters.serviceId)
    params.set("serviceId", filters.serviceId);
  const query = params.toString();
  return query ? `${appointmentPath}?${query}` : appointmentPath;
}

export async function calendarAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  const canSeeAll = session.capabilities.includes("appointments:read");
  if (!canSeeAll && !session.capabilities.includes("appointments:read-own"))
    redirect("/workspace?notice=appointments-access");
  return { request, session, canSeeAll };
}

export async function getCalendar(
  {
    request,
    canSeeAll,
  }: NonNullable<Awaited<ReturnType<typeof calendarAccess>>>,
  filters: Filters,
) {
  const query = calendarParams(filters);
  const response = await sessionApiRequest(
    canSeeAll ? `appointments?${query}` : `me/appointments?${query}`,
    request,
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    redirect("/workspace?notice=appointments-access");
  if (response?.status === 400) return { status: "invalid" } as const;
  const data = response?.ok
    ? ((await response.json().catch(() => null)) as Calendar | null)
    : null;
  return data
    ? ({ status: "ready", data } as const)
    : ({ status: "unavailable" } as const);
}

export function shiftCalendarDate(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  const formatted = date.toISOString().slice(0, 10);
  return /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(formatted) ? formatted : undefined;
}
