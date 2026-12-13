export const openingHoursPath = "/workspace/settings/hours";
export const openingHoursDraft = "opening_hours_draft";

export const openingWeekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export type OpeningHoursDay = {
  weekday: number;
  opensAt: string | null;
  closesAt: string | null;
};

export type OpeningHours = {
  timezone: string;
  revision: string | null;
  days: OpeningHoursDay[];
};
