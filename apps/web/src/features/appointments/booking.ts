import type { AppointmentStatus } from "./calendar";

export const bookingPath = "/workspace/appointments/new";
export const appointmentPath = "/workspace/appointments";
export const bookingCustomerSearch = "booking_customer_search";
export const bookingDraftCookie = "appointment_booking_draft";

export const bookingIdPattern =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const bookingTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const bookingSources = {
  WALK_IN: "Walk-in",
  PHONE: "Phone",
  ONLINE: "Online",
  WHATSAPP: "WhatsApp",
};
export type BookingSource = keyof typeof bookingSources;
export type BookingContext = {
  serviceId: string;
  staffId: string;
  date: string;
  startTime: string;
};
export type BookingDraft = {
  key: string;
  requestId: string;
  startTime: string;
  source: BookingSource;
  customerId: string | null;
  notes: string;
};
type ScheduledTime = {
  staffName: string;
  date: string;
  startsAt: string;
  endsAt: string;
};
export type BookedAppointment = {
  id: string;
  status: AppointmentStatus;
  source: BookingSource;
  notes: string | null;
  customerName: string | null;
  timezone: string;
  history: {
    toStatus: AppointmentStatus;
    occurredAt: string;
    changedBy: string;
    reason: string | null;
  }[];
  reschedules: {
    version: number;
    occurredAt: string;
    changedBy: string;
    previous: ScheduledTime;
    next: ScheduledTime;
  }[];
  services: (ScheduledTime & {
    serviceName: string;
    durationMinutes: number;
  })[];
};

export function bookingUrl(context: BookingContext, error?: string) {
  const query = new URLSearchParams(context);
  if (error) query.set("error", error);
  return `${bookingPath}?${query}`;
}

export function isBookingContext(
  value: Record<string, unknown>,
): value is BookingContext {
  return (
    typeof value.serviceId === "string" &&
    bookingIdPattern.test(value.serviceId) &&
    typeof value.staffId === "string" &&
    bookingIdPattern.test(value.staffId) &&
    typeof value.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
    typeof value.startTime === "string" &&
    bookingTimePattern.test(value.startTime)
  );
}

const errors: Readonly<Record<string, string>> = {
  session: "Couldn’t verify your session. Please try again.",
  fields: "Check the appointment details and try again.",
  booking_customer_required: "Select a customer for this booking source.",
  booking_customer_unavailable:
    "This customer profile is unavailable. Choose an active customer.",
  booking_conflict:
    "This staff member already has an appointment at that time. Choose another time.",
  booking_slot_changed:
    "That time no longer fits the salon or staff schedule. Check the available start times.",
  booking_service_changed:
    "The service has changed. Review availability before booking.",
  save: "Couldn’t confirm the appointment. Retry with the same details to check the result.",
};

export function bookingError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
