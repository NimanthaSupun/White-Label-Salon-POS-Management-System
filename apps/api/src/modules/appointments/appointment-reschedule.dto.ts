import { BadRequestException } from '@nestjs/common';
import { parseClockMinutes, parseSalonDate } from '../schedule-clock';
import { parseBookingId } from './appointment-booking.dto';
import { parseAvailabilityDay } from './appointment-availability.dto';

export function parseRescheduleDate(query: Record<string, unknown>) {
  if (Object.keys(query).some((key) => key !== 'date'))
    throw new BadRequestException('Choose a date');
  return parseAvailabilityDay(query.date, true);
}

export function parseRescheduleCommand(input: unknown) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (key) => !['date', 'startTime', 'staffId', 'version'].includes(key),
    )
  )
    throw new BadRequestException('Invalid rescheduling fields');
  const body = input as Record<string, unknown>;
  const date = parseSalonDate(body.date);
  const version = body.version;
  if (
    !date ||
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 0 ||
    version >= 2147483647
  )
    throw new BadRequestException('Choose a valid date and schedule version');
  return {
    date,
    startMinute: parseClockMinutes(body.startTime),
    staffId: parseBookingId(body.staffId),
    version,
  };
}
