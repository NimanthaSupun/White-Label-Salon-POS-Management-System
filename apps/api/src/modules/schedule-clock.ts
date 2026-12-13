import { BadRequestException } from '@nestjs/common';

export const scheduleTimezone = 'Asia/Colombo';

export function parseClockMinutes(value: unknown, end = false) {
  if (end && (value === '00:00' || value === '24:00')) return 1440;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw new BadRequestException('Enter a valid time');
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function formatClockMinutes(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
