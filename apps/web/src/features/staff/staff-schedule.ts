export const scheduleWeekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export type StaffHours = {
  today: string;
  timezone: string;
  entries: StaffHoursEntry[];
};

export type StaffHoursEntry = {
  id: string;
  weekday: number;
  startsAt: string;
  endsAt: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  revision: string;
  state: "upcoming" | "current" | "ended" | "cancelled";
  canEnd: boolean;
  canCancel: boolean;
};

const errors: Readonly<Record<string, string>> = {
  session: "Couldn’t verify your session. Try again.",
  fields:
    "Check the times and dates. A block must finish after it starts and its date range must include the selected weekday.",
  missing: "This staff profile or working hours block is no longer available.",
  unavailable:
    "Couldn’t confirm the save. Review the working hours before trying again.",
  staff_archived: "This staff profile is archived.",
  schedule_overlap: "These hours overlap another block for this staff member.",
  schedule_stale:
    "The working hours changed. Review the latest dates and times before trying again.",
  schedule_closed: "This working hours block is already closed.",
  schedule_started:
    "Only upcoming blocks can be cancelled. Set an end date to finish a block already in effect.",
  schedule_end_date:
    "Choose an end date on or after today that includes at least one occurrence and stays within this block.",
};

export function staffHoursError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
