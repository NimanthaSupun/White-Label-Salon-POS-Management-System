import { BadRequestException } from '@nestjs/common';
import { AppointmentSource } from '../../generated/prisma/client';
import { parseClockMinutes, parseSalonDate } from '../schedule-clock';

const keys = [
  'date',
  'startTime',
  'staffId',
  'serviceId',
  'expectedDurationMinutes',
  'customerId',
  'source',
  'notes',
  'requestId',
];

export function parseBookingId(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  )
    throw new BadRequestException('Choose a valid appointment reference');
  return value.toLowerCase();
}

export function parseAppointmentBooking(input: unknown) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  )
    throw new BadRequestException('Invalid appointment fields');

  const body = input as Record<string, unknown>;
  const date = parseSalonDate(body.date);
  if (!date) throw new BadRequestException('Choose a valid appointment date');
  const { source, expectedDurationMinutes } = body;
  if (
    source !== AppointmentSource.WALK_IN &&
    source !== AppointmentSource.PHONE &&
    source !== AppointmentSource.ONLINE &&
    source !== AppointmentSource.WHATSAPP
  )
    throw new BadRequestException('Choose an appointment source');
  const customerId =
    body.customerId == null ? null : parseBookingId(body.customerId);
  if (!customerId && source !== AppointmentSource.WALK_IN)
    throw new BadRequestException({
      code: 'booking_customer_required',
      message: 'Select a customer for this booking source',
    });
  if (
    typeof expectedDurationMinutes !== 'number' ||
    !Number.isInteger(expectedDurationMinutes) ||
    expectedDurationMinutes < 1 ||
    expectedDurationMinutes > 1440
  )
    throw new BadRequestException('Choose a service that fits within one day');

  const notesInput = body.notes ?? '';
  if (
    typeof notesInput !== 'string' ||
    [...notesInput].length > 500 ||
    /[\p{Cc}\p{Cs}]/u.test(notesInput.replace(/[\r\n\t]/g, ''))
  )
    throw new BadRequestException('Enter notes of up to 500 characters');

  return {
    date,
    startMinute: parseClockMinutes(body.startTime),
    expectedDurationMinutes,
    staffId: parseBookingId(body.staffId),
    serviceId: parseBookingId(body.serviceId),
    requestId: parseBookingId(body.requestId),
    customerId,
    source,
    notes: notesInput.replace(/\r\n?/g, '\n').trim() || null,
  };
}
