import { appointmentPath } from "./booking";

export function reschedulePath(id: string, date?: string, error?: string) {
  const path = `${appointmentPath}/${id}/reschedule` as const;
  const query = new URLSearchParams();
  if (date) query.set("date", date);
  if (error) query.set("error", error);
  return query.size ? `${path}?${query}` : path;
}

const errors: Readonly<Record<string, string>> = {
  availability_date: "Choose a valid appointment date.",
  availability_past: "Choose today or a future date.",
  booking_service_changed: "This service is unavailable for rescheduling.",
  booking_conflict:
    "Another appointment now occupies that time. Choose a different start.",
  booking_slot_changed:
    "That time no longer fits the salon or staff schedule. Choose a different start.",
  reschedule_status: "Only booked appointments can be rescheduled.",
  reschedule_services:
    "This appointment requires a different rescheduling workflow.",
  reschedule_stale:
    "Someone moved this appointment. Review its current time before trying again.",
  reschedule_unchanged: "Choose a different time or staff member.",
  fields: "Check the date and start time.",
  unavailable:
    "Couldn’t confirm the move. Check the current appointment time before trying again.",
};

export function rescheduleMessage(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
