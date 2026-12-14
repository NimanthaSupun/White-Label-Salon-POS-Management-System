import {
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import {
  formatClockMinutes,
  formatSalonInterval,
  salonClock,
  salonInstant,
  scheduleTimezone,
} from '../schedule-clock';
import type { parseAvailabilityDay } from './appointment-availability.dto';
import { rescheduleTarget } from './appointment-reschedule.service';
import { availableStartWindows, excludeStart } from './availability-windows';
import {
  activeService,
  conflict,
  qualifiedStaff,
  workingHoursOn,
} from './booking-policy';

@Injectable()
export class AppointmentAvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  async options() {
    try {
      const services = await this.prisma.client.service.findMany({
        where: activeService,
        orderBy: [{ name: 'asc' }, { code: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, code: true, durationMinutes: true },
      });
      return {
        services,
        date: salonClock().date.toISOString().slice(0, 10),
        timezone: scheduleTimezone,
      };
    } catch {
      throw new ServiceUnavailableException(
        'Availability options are unavailable',
      );
    }
  }

  async find(
    { date, earliestMinute }: ReturnType<typeof parseAvailabilityDay>,
    selection: { serviceId: string } | { appointmentId: string },
  ) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          const resolved =
            'appointmentId' in selection
              ? await rescheduleTarget(tx, selection.appointmentId)
              : selection;
          const target = 'line' in resolved ? resolved : null;
          const serviceId =
            'line' in resolved ? resolved.line.serviceId : resolved.serviceId;
          const active = await tx.service.findUnique({
            where: { id: serviceId, ...activeService },
            select: { id: true, name: true, durationMinutes: true },
          });
          if (!active) {
            if (target)
              throw conflict(
                'booking_service_changed',
                'This service is unavailable',
              );
            throw new NotFoundException('This service is unavailable');
          }
          const service = target
            ? {
                id: active.id,
                name: target.line.serviceNameSnapshot,
                durationMinutes: target.line.durationMinutes,
              }
            : active;
          const summary = {
            date: date.toISOString().slice(0, 10),
            timezone: scheduleTimezone,
            service,
            ...(target && {
              current: {
                version: target.version,
                staffId: target.line.staffId,
                staffName: target.line.staff.displayName,
                ...formatSalonInterval(
                  target.line.startsAt,
                  target.line.endsAt,
                ),
              },
            }),
          };
          const weekday = date.getUTCDay() || 7;
          const hours = await tx.businessHours.findMany({
            select: { weekday: true, opensMinute: true, closesMinute: true },
          });
          if (!hours.length)
            return { ...summary, status: 'hours_unset', staff: [] };
          const opening = hours.find((row) => row.weekday === weekday);
          if (opening?.opensMinute == null || opening.closesMinute == null)
            return { ...summary, status: 'closed', staff: [] };
          const openingHours = {
            startMinute: opening.opensMinute,
            endMinute: opening.closesMinute,
          };
          const qualified = await tx.staff.findMany({
            where: qualifiedStaff(service.id),
            orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              displayName: true,
              schedules: {
                where: workingHoursOn(date),
                select: { startMinute: true, endMinute: true },
              },
            },
          });
          if (!qualified.length)
            return { ...summary, status: 'no_qualified_staff', staff: [] };

          const dayStart = salonInstant(date, 0);
          const dayEnd = salonInstant(date, 1440);
          const currentStart =
            target &&
            target.line.startsAt >= dayStart &&
            target.line.startsAt < dayEnd
              ? salonClock(target.line.startsAt).minute
              : null;
          const appointments = await tx.appointmentService.findMany({
            where: {
              staffId: { in: qualified.map(({ id }) => id) },
              blocking: true,
              ...(target && { id: { not: target.line.id } }),
              startsAt: { lt: dayEnd },
              endsAt: { gt: dayStart },
            },
            select: { staffId: true, startsAt: true, endsAt: true },
          });
          const occupied = new Map<
            string,
            { startMinute: number; endMinute: number }[]
          >();
          for (const { staffId, startsAt, endsAt } of appointments) {
            const slots = occupied.get(staffId) ?? [];
            slots.push({
              startMinute:
                startsAt <= dayStart ? 0 : salonClock(startsAt).minute,
              endMinute:
                endsAt >= dayEnd ? 1440 : salonClock(endsAt).nextWholeMinute,
            });
            occupied.set(staffId, slots);
          }

          const staff = qualified.flatMap(({ schedules, ...person }) => {
            const ranges = availableStartWindows(
              schedules,
              openingHours,
              service.durationMinutes,
              earliestMinute,
              occupied.get(person.id),
            );
            const candidates =
              currentStart !== null && person.id === target?.line.staffId
                ? excludeStart(ranges, currentStart)
                : ranges;
            const windows = candidates.map((window) => ({
              earliestStart: formatClockMinutes(window.earliestStart),
              latestStart: formatClockMinutes(window.latestStart),
              endsBy: formatClockMinutes(window.endsBy),
            }));
            return windows.length ? [{ ...person, windows }] : [];
          });
          return {
            ...summary,
            status: staff.length ? 'available' : 'no_windows',
            staff,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Appointment availability is unavailable',
      );
    }
  }
}
