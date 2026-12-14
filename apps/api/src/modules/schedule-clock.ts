import { BadRequestException } from '@nestjs/common';

export const scheduleTimezone = 'Asia/Colombo';
const salonClockFormatter = new Intl.DateTimeFormat('en', {
  timeZone: scheduleTimezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function parseSalonDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value))
    return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? date
    : null;
}

export function salonClock(now = new Date()) {
  const parts = Object.fromEntries(
    salonClockFormatter
      .formatToParts(now)
      .map(({ type, value }) => [type, value]),
  );
  const date = new Date(0);
  date.setUTCFullYear(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
  );
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  const minuteInProgress =
    Number(parts.second) > 0 || now.getUTCMilliseconds() > 0;
  return { date, minute, nextWholeMinute: minute + (minuteInProgress ? 1 : 0) };
}

export function salonInstant(date: Date, minute: number) {
  const target = date.getTime() + minute * 60_000;
  let instant = new Date(target);
  // Resolve the selected salon wall time without relying on the server timezone.
  for (let attempt = 0; attempt < 3; attempt++) {
    const observed = salonClock(instant);
    const difference =
      target - (observed.date.getTime() + observed.minute * 60_000);
    if (!difference) return instant;
    instant = new Date(instant.getTime() + difference);
  }
  throw new BadRequestException('Choose a valid time in the salon timezone');
}

export function parseClockMinutes(value: unknown, end = false) {
  if (end && (value === '00:00' || value === '24:00')) return 1440;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw new BadRequestException('Enter a valid time');
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function formatClockMinutes(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function formatSalonInterval(startsAt: Date, endsAt: Date) {
  const start = salonClock(startsAt);
  const end = salonClock(endsAt);
  return {
    date: start.date.toISOString().slice(0, 10),
    startsAt: formatClockMinutes(start.minute),
    endsAt:
      end.date.getTime() === start.date.getTime()
        ? formatClockMinutes(end.minute)
        : '24:00',
  };
}
