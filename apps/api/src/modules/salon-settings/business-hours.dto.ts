import { BadRequestException } from '@nestjs/common';
import { parseClockMinutes } from '../schedule-clock';

export const weekdays = [1, 2, 3, 4, 5, 6, 7] as const;

export type BusinessHoursDay = {
  weekday: number;
  opensMinute: number | null;
  closesMinute: number | null;
};

function objectFields(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  ) {
    throw new BadRequestException('Invalid opening hours fields');
  }
  return input as Record<string, unknown>;
}

function dayError(weekday: number) {
  return new BadRequestException({
    code: 'business_hours_invalid_day',
    weekday,
    message:
      'Set both times and close after opening, or clear both times for a closed day',
  });
}

function parseDay(input: unknown): BusinessHoursDay {
  const { weekday, opensAt, closesAt } = objectFields(input, [
    'weekday',
    'opensAt',
    'closesAt',
  ]);
  if (
    typeof weekday !== 'number' ||
    !Number.isInteger(weekday) ||
    weekday < 1 ||
    weekday > 7
  )
    throw new BadRequestException('Choose one entry per weekday');
  if (opensAt === null && closesAt === null)
    return { weekday, opensMinute: null, closesMinute: null };
  let opensMinute: number;
  let closesMinute: number;
  try {
    opensMinute = parseClockMinutes(opensAt);
    closesMinute = parseClockMinutes(closesAt, true);
  } catch (error) {
    if (error instanceof BadRequestException) throw dayError(weekday);
    throw error;
  }
  if (opensMinute >= closesMinute) throw dayError(weekday);
  return { weekday, opensMinute, closesMinute };
}

export function parseOpeningHours(input: unknown) {
  const { days, revision } = objectFields(input, ['days', 'revision']);
  if (
    revision !== null &&
    (typeof revision !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(revision))
  )
    throw new BadRequestException('Reload before saving opening hours');
  if (!Array.isArray(days) || days.length !== weekdays.length)
    throw new BadRequestException('Provide all seven weekdays');
  const entries = days.map(parseDay).sort((a, b) => a.weekday - b.weekday);
  if (entries.some((entry, index) => entry.weekday !== weekdays[index]))
    throw new BadRequestException('Provide each weekday once');
  return { days: entries, revision };
}
