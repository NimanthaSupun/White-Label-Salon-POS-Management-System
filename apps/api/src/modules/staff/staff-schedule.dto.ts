import { BadRequestException } from '@nestjs/common';
import { readFields, readRevision } from './staff.dto';

export const scheduleTimezone = 'Asia/Colombo';

const dayMs = 86_400_000;

export function weekdayDate(date: Date, weekday: number, direction: 1 | -1) {
  const currentDay = date.getUTCDay() || 7;
  const days = ((weekday - currentDay) * direction + 7) % 7;
  return new Date(date.getTime() + direction * days * dayMs);
}

export function salonToday() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: scheduleTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return new Date(`${values.year}-${values.month}-${values.day}T00:00:00.000Z`);
}

function dateField(value: unknown) {
  if (typeof value === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    )
      return date;
  }
  throw new BadRequestException('Enter a valid schedule date');
}

function timeField(value: unknown, end = false) {
  if (end && (value === '00:00' || value === '24:00')) return 1440;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw new BadRequestException('Enter a valid time');
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function parseScheduleCreate(input: unknown) {
  const { weekday, startsAt, endsAt, effectiveFrom, effectiveTo } = readFields(
    input,
    ['weekday', 'startsAt', 'endsAt', 'effectiveFrom', 'effectiveTo'],
  );
  if (
    typeof weekday !== 'number' ||
    !Number.isInteger(weekday) ||
    weekday < 1 ||
    weekday > 7
  )
    throw new BadRequestException('Choose a weekday');
  const startMinute = timeField(startsAt);
  const endMinute = timeField(endsAt, true);
  if (startMinute >= endMinute)
    throw new BadRequestException(
      'The end time must be after the start time on the same day',
    );
  const from = dateField(effectiveFrom);
  const to = effectiveTo == null ? null : dateField(effectiveTo);
  if (to && to < weekdayDate(from, weekday, 1))
    throw new BadRequestException(
      'The date range must include the selected weekday',
    );
  return {
    weekday,
    startMinute,
    endMinute,
    effectiveFrom: from,
    effectiveTo: to,
  };
}

export function parseScheduleEnd(input: unknown) {
  const { effectiveTo, revision } = readFields(input, [
    'effectiveTo',
    'revision',
  ]);
  return {
    effectiveTo: dateField(effectiveTo),
    revision: readRevision(revision),
  };
}

export function parseScheduleCancel(input: unknown) {
  return readRevision(readFields(input, ['revision']).revision);
}
