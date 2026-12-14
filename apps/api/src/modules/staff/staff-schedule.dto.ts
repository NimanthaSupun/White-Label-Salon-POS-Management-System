import { BadRequestException } from '@nestjs/common';
import {
  parseClockMinutes,
  parseSalonDate,
  salonClock,
} from '../schedule-clock';
import { readFields, readRevision } from './staff.dto';

const dayMs = 86_400_000;

export function weekdayDate(date: Date, weekday: number, direction: 1 | -1) {
  const currentDay = date.getUTCDay() || 7;
  const days = ((weekday - currentDay) * direction + 7) % 7;
  return new Date(date.getTime() + direction * days * dayMs);
}

export function salonToday() {
  return salonClock().date;
}

function dateField(value: unknown) {
  const date = parseSalonDate(value);
  if (date) return date;
  throw new BadRequestException('Enter a valid schedule date');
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
  const startMinute = parseClockMinutes(startsAt);
  const endMinute = parseClockMinutes(endsAt, true);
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
