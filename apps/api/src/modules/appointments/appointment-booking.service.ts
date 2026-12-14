import { createHash } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isExclusionViolation } from '../../database/prisma-constraints';
import { PrismaService } from '../../database/prisma.service';
import {
  AppointmentStatus,
  Prisma,
  ServicePriceMode,
} from '../../generated/prisma/client';
import { formatSalonInterval, scheduleTimezone } from '../schedule-clock';
import type { parseAppointmentBooking } from './appointment-booking.dto';
import {
  assertFutureStart,
  bookingInterval,
  conflict,
  lockBookingSchedule,
  lockService,
  validateWorkingTime,
} from './booking-policy';

const appointmentSelect = {
  id: true,
  source: true,
  status: true,
  notes: true,
  requestHash: true,
  customer: { select: { displayName: true } },
  statusHistory: {
    orderBy: [{ occurredAt: 'asc' }, { toStatus: 'asc' }],
    select: {
      toStatus: true,
      occurredAt: true,
      reason: true,
      changedBy: { select: { email: true } },
    },
  },
  reschedules: {
    orderBy: { version: 'desc' },
    select: {
      version: true,
      occurredAt: true,
      previousStart: true,
      previousEnd: true,
      nextStart: true,
      nextEnd: true,
      previousStaff: { select: { displayName: true } },
      nextStaff: { select: { displayName: true } },
      changedBy: { select: { email: true } },
    },
  },
  services: {
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: {
      startsAt: true,
      endsAt: true,
      durationMinutes: true,
      serviceNameSnapshot: true,
      staff: { select: { displayName: true } },
    },
  },
} satisfies Prisma.AppointmentSelect;

type Appointment = Prisma.AppointmentGetPayload<{
  select: typeof appointmentSelect;
}>;
type Booking = ReturnType<typeof parseAppointmentBooking>;

function confirmation(appointment: Appointment) {
  return {
    id: appointment.id,
    status: appointment.status,
    source: appointment.source,
    notes: appointment.notes,
    customerName: appointment.customer?.displayName ?? null,
    timezone: scheduleTimezone,
    history: appointment.statusHistory.map(({ changedBy, ...event }) => ({
      ...event,
      changedBy: changedBy.email,
    })),
    reschedules: appointment.reschedules.map((event) => ({
      version: event.version,
      occurredAt: event.occurredAt,
      changedBy: event.changedBy.email,
      previous: {
        staffName: event.previousStaff.displayName,
        ...formatSalonInterval(event.previousStart, event.previousEnd),
      },
      next: {
        staffName: event.nextStaff.displayName,
        ...formatSalonInterval(event.nextStart, event.nextEnd),
      },
    })),
    services: appointment.services.map((line) => ({
      serviceName: line.serviceNameSnapshot,
      staffName: line.staff.displayName,
      ...formatSalonInterval(line.startsAt, line.endsAt),
      durationMinutes: line.durationMinutes,
    })),
  };
}

function repeatBooking(existing: Appointment, requestHash: string) {
  if (existing.requestHash !== requestHash)
    throw new ConflictException({
      code: 'booking_request_used',
      message: 'This request already saved a different appointment',
      appointmentId: existing.id,
    });
  return confirmation(existing);
}

@Injectable()
export class AppointmentBookingService {
  constructor(private readonly prisma: PrismaService) {}

  async read(id: string) {
    return this.readWhere({ id });
  }

  async readRequest(requestId: string, actorUserId: string) {
    return this.readWhere({
      createdByUserId_requestId: { createdByUserId: actorUserId, requestId },
    });
  }

  private async readWhere(where: Prisma.AppointmentWhereUniqueInput) {
    const appointment = await this.prisma.client.appointment
      .findUnique({
        where,
        select: appointmentSelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException('Appointment is unavailable');
      });
    if (!appointment) throw new NotFoundException('Appointment not found');
    return confirmation(appointment);
  }

  async create(booking: Booking, actorUserId: string) {
    const requestHash = createHash('sha256')
      .update(JSON.stringify(booking))
      .digest('hex');
    const where = {
      createdByUserId_requestId: {
        createdByUserId: actorUserId,
        requestId: booking.requestId,
      },
    };

    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const existing = await tx.appointment.findUnique({
          where,
          select: appointmentSelect,
        });
        if (existing) return repeatBooking(existing, requestHash);

        await lockBookingSchedule(tx, booking.staffId);
        const afterWaiting = await tx.appointment.findUnique({
          where,
          select: appointmentSelect,
        });
        if (afterWaiting) return repeatBooking(afterWaiting, requestHash);

        const service = await lockService(tx, booking.serviceId);
        if (service.durationMinutes !== booking.expectedDurationMinutes)
          throw conflict(
            'booking_service_changed',
            'The service duration changed. Check availability again',
          );

        const { startsAt: starting, endsAt: ending } = bookingInterval(
          booking.date,
          booking.startMinute,
          service.durationMinutes,
        );
        await validateWorkingTime(tx, booking, service.durationMinutes);
        if (booking.customerId) {
          const [customer] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM customers WHERE id = ${booking.customerId}::uuid
              AND archived_at IS NULL FOR SHARE
          `;
          if (!customer)
            throw conflict(
              'booking_customer_unavailable',
              'Choose an active customer',
            );
        }
        assertFutureStart(starting);

        const saved = await tx.appointment.create({
          data: {
            customerId: booking.customerId,
            createdByUserId: actorUserId,
            source: booking.source,
            notes: booking.notes,
            requestId: booking.requestId,
            requestHash,
            statusHistory: {
              create: {
                toStatus: AppointmentStatus.BOOKED,
                changedByUserId: actorUserId,
              },
            },
            services: {
              create: {
                serviceId: service.id,
                staffId: booking.staffId,
                startsAt: starting,
                endsAt: ending,
                durationMinutes: service.durationMinutes,
                serviceNameSnapshot: service.name,
                quotedPrice:
                  service.priceMode === ServicePriceMode.FIXED
                    ? service.basePrice
                    : null,
              },
            },
          },
          select: appointmentSelect,
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'appointment.created',
            targetType: 'Appointment',
            targetId: saved.id,
            changes: {
              serviceId: service.id,
              staffId: booking.staffId,
              source: saved.source,
              startsAt: starting.toISOString(),
              endsAt: ending.toISOString(),
            },
          },
        });
        return confirmation(saved);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (isExclusionViolation(error))
        throw conflict(
          'booking_conflict',
          'This staff member already has an appointment at that time',
        );
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const saved = await this.prisma.client.appointment
          .findUnique({ where, select: appointmentSelect })
          .catch(() => null);
        if (saved) return repeatBooking(saved, requestHash);
      }
      throw new ServiceUnavailableException(
        'Could not confirm the appointment',
      );
    }
  }
}
