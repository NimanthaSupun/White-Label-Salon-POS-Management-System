import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { salonInstant } from '../schedule-clock';
import { availableStartWindows } from './availability-windows';

export const activeService = {
  active: true,
  category: { active: true },
} as const;

export function qualifiedStaff(serviceId: string) {
  return {
    archivedAt: null,
    canTakeBookings: true,
    serviceAssignments: { some: { serviceId, active: true } },
  } as const;
}

export function workingHoursOn(date: Date) {
  return {
    weekday: date.getUTCDay() || 7,
    cancelledAt: null,
    effectiveFrom: { lte: date },
    OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }],
  };
}

export function conflict(code: string, message: string) {
  return new ConflictException({ code, message });
}

export async function lockBookingSchedule(
  tx: Prisma.TransactionClient,
  staffId: string,
  previousStaffId = staffId,
) {
  // Opening hours edits take the exclusive advisory lock.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(41724, 3)::text`;
  await tx.$queryRaw`SELECT id FROM staff
    WHERE id IN (${staffId}::uuid, ${previousStaffId}::uuid) ORDER BY id FOR UPDATE`;
}

export function bookingInterval(
  date: Date,
  startMinute: number,
  durationMinutes: number,
) {
  const endMinute = startMinute + durationMinutes;
  if (endMinute > 1440)
    throw conflict(
      'booking_slot_changed',
      'Choose a start that fits in the salon day',
    );
  const startsAt = salonInstant(date, startMinute);
  const endsAt = salonInstant(date, endMinute);
  if (endsAt.getTime() - startsAt.getTime() !== durationMinutes * 60_000)
    throw conflict('booking_slot_changed', 'Choose another start time');
  return { startsAt, endsAt };
}

export function assertFutureStart(startsAt: Date) {
  if (startsAt.getTime() < Date.now())
    throw conflict('booking_slot_changed', 'Choose a future start');
}

export async function lockService(
  tx: Prisma.TransactionClient,
  serviceId: string,
) {
  const current = await tx.service.findUnique({
    where: { id: serviceId },
    select: { categoryId: true },
  });
  if (!current)
    throw conflict('booking_service_changed', 'Choose an active service');
  // The catalog also takes the category lock before changing a service.
  await tx.$queryRaw`SELECT id FROM service_categories WHERE id = ${current.categoryId}::uuid FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM services WHERE id = ${serviceId}::uuid FOR SHARE`;
  const service = await tx.service.findUnique({
    where: {
      id: serviceId,
      categoryId: current.categoryId,
      ...activeService,
    },
    select: {
      id: true,
      name: true,
      durationMinutes: true,
      priceMode: true,
      basePrice: true,
    },
  });
  if (!service)
    throw conflict(
      'booking_service_changed',
      'The service changed. Check availability again',
    );
  return service;
}

export async function validateWorkingTime(
  tx: Prisma.TransactionClient,
  booking: {
    date: Date;
    staffId: string;
    serviceId: string;
    startMinute: number;
  },
  durationMinutes: number,
) {
  const schedule = workingHoursOn(booking.date);
  const [opening, staff] = await Promise.all([
    tx.businessHours.findUnique({ where: { weekday: schedule.weekday } }),
    tx.staff.findUnique({
      where: { id: booking.staffId, ...qualifiedStaff(booking.serviceId) },
      select: {
        schedules: {
          where: schedule,
          select: { startMinute: true, endMinute: true },
        },
      },
    }),
  ]);
  if (
    opening?.opensMinute == null ||
    opening.closesMinute == null ||
    !staff ||
    !availableStartWindows(
      staff.schedules,
      { startMinute: opening.opensMinute, endMinute: opening.closesMinute },
      durationMinutes,
      booking.startMinute,
    ).some((window) => window.earliestStart === booking.startMinute)
  ) {
    throw conflict(
      'booking_slot_changed',
      'This time no longer fits the salon or staff schedule',
    );
  }
}
