import {
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isExclusionViolation } from '../../database/prisma-constraints';
import { PrismaService } from '../../database/prisma.service';
import { AppointmentStatus, Prisma } from '../../generated/prisma/client';
import {
  assertFutureStart,
  bookingInterval,
  conflict,
  lockBookingSchedule,
  lockService,
  validateWorkingTime,
} from './booking-policy';
import type { parseRescheduleCommand } from './appointment-reschedule.dto';

export async function rescheduleTarget(
  tx: Prisma.TransactionClient,
  id: string,
) {
  const appointment = await tx.appointment.findUnique({
    where: { id },
    select: {
      status: true,
      scheduleVersion: true,
      services: {
        take: 2,
        select: {
          id: true,
          serviceId: true,
          serviceNameSnapshot: true,
          staffId: true,
          staff: { select: { displayName: true } },
          startsAt: true,
          endsAt: true,
          durationMinutes: true,
          blocking: true,
        },
      },
    },
  });
  if (!appointment) throw new NotFoundException('Appointment not found');
  if (appointment.status !== AppointmentStatus.BOOKED)
    throw conflict(
      'reschedule_status',
      'Only booked appointments can be rescheduled',
    );
  const [line] = appointment.services;
  if (appointment.services.length !== 1 || !line.blocking)
    throw conflict(
      'reschedule_services',
      'This appointment requires a different rescheduling workflow',
    );
  return { version: appointment.scheduleVersion, line };
}

@Injectable()
export class AppointmentRescheduleService {
  constructor(private readonly prisma: PrismaService) {}

  async move(
    id: string,
    {
      date,
      startMinute,
      staffId,
      version,
    }: ReturnType<typeof parseRescheduleCommand>,
    actorUserId: string,
  ) {
    try {
      await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM appointments WHERE id = ${id}::uuid FOR UPDATE`;
          const { line, version: currentVersion } = await rescheduleTarget(
            tx,
            id,
          );
          if (version !== currentVersion)
            throw conflict(
              'reschedule_stale',
              'The appointment has already moved',
            );

          await lockBookingSchedule(tx, staffId, line.staffId);
          await lockService(tx, line.serviceId);
          const { startsAt, endsAt } = bookingInterval(
            date,
            startMinute,
            line.durationMinutes,
          );
          if (
            line.staffId === staffId &&
            line.startsAt.getTime() === startsAt.getTime()
          )
            throw conflict(
              'reschedule_unchanged',
              'Choose a different time or staff member',
            );
          await validateWorkingTime(
            tx,
            { date, startMinute, staffId, serviceId: line.serviceId },
            line.durationMinutes,
          );
          assertFutureStart(startsAt);

          await tx.appointmentService.update({
            where: { id: line.id },
            data: { staffId, startsAt, endsAt },
          });
          await tx.appointment.update({
            where: { id },
            data: { scheduleVersion: { increment: 1 } },
          });
          await tx.appointmentReschedule.create({
            data: {
              appointmentId: id,
              version: currentVersion + 1,
              changedByUserId: actorUserId,
              previousStaffId: line.staffId,
              previousStart: line.startsAt,
              previousEnd: line.endsAt,
              nextStaffId: staffId,
              nextStart: startsAt,
              nextEnd: endsAt,
            },
          });
          await tx.auditEvent.create({
            data: {
              actorUserId,
              action: 'appointment.rescheduled',
              targetType: 'Appointment',
              targetId: id,
              changes: {
                version: currentVersion + 1,
                before: {
                  staffId: line.staffId,
                  startsAt: line.startsAt.toISOString(),
                  endsAt: line.endsAt.toISOString(),
                },
                after: {
                  staffId,
                  startsAt: startsAt.toISOString(),
                  endsAt: endsAt.toISOString(),
                },
              },
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (isExclusionViolation(error))
        throw conflict(
          'booking_conflict',
          'This staff member already has an appointment at that time',
        );
      throw new ServiceUnavailableException(
        'Could not confirm the new appointment time',
      );
    }
  }
}
