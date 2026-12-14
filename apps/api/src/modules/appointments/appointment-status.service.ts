import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { hasCapability } from '../../auth/access';
import type { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../database/prisma.service';
import { AppointmentStatus, Prisma } from '../../generated/prisma/client';

const S = AppointmentStatus;
const nextStatus: Readonly<
  Partial<Record<AppointmentStatus, AppointmentStatus>>
> = {
  BOOKED: S.ARRIVED,
  ARRIVED: S.IN_SERVICE,
  IN_SERVICE: S.COMPLETED,
};

function isStatus(value: unknown): value is AppointmentStatus {
  return typeof value === 'string' && Object.hasOwn(S, value);
}

export function parseStatusCommand(input: unknown) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (key) => !['expectedStatus', 'status', 'reason'].includes(key),
    )
  )
    throw new BadRequestException('Invalid appointment status fields');
  const { expectedStatus, status, reason } = input as Record<string, unknown>;
  if (!isStatus(expectedStatus) || !isStatus(status))
    throw new BadRequestException('Choose a valid appointment status');

  if (status === S.CANCELLED) {
    if (
      typeof reason !== 'string' ||
      !reason.trim() ||
      [...reason.trim()].length > 300 ||
      /[\p{Cc}\p{Cs}]/u.test(reason)
    )
      throw new BadRequestException({
        code: 'appointment_cancellation_reason',
        message: 'Enter a cancellation reason of up to 300 characters',
      });
    return { expectedStatus, status, reason: reason.trim() };
  }
  if (reason !== undefined)
    throw new BadRequestException('A reason is only accepted for cancellation');
  return { expectedStatus, status, reason: null };
}

@Injectable()
export class AppointmentStatusService {
  constructor(private readonly prisma: PrismaService) {}

  async change(
    id: string,
    { expectedStatus, status, reason }: ReturnType<typeof parseStatusCommand>,
    actor: AuthUser,
  ) {
    const cancel = status === S.CANCELLED;
    if (cancel && !hasCapability(actor.role, 'appointments:cancel'))
      throw new ForbiddenException(
        'Only the salon owner can cancel appointments',
      );
    if (
      cancel
        ? expectedStatus !== S.BOOKED && expectedStatus !== S.ARRIVED
        : nextStatus[expectedStatus] !== status
    )
      throw new ConflictException({
        code: 'appointment_status_invalid',
        message: 'This appointment cannot move to the requested status',
      });

    try {
      await this.prisma.client.$transaction(
        async (tx) => {
          const updated = await tx.appointment.updateMany({
            where: { id, status: expectedStatus },
            data: { status },
          });
          if (updated.count === 0) {
            const current = await tx.appointment.findUnique({
              where: { id },
              select: { status: true },
            });
            if (!current) throw new NotFoundException('Appointment not found');
            throw new ConflictException({
              code: 'appointment_status_changed',
              message: 'The appointment status already changed',
              currentStatus: current.status,
            });
          }

          if (cancel) {
            await tx.appointmentService.updateMany({
              where: { appointmentId: id },
              data: { blocking: false },
            });
          }
          await tx.appointmentStatusHistory.create({
            data: {
              appointmentId: id,
              fromStatus: expectedStatus,
              toStatus: status,
              changedByUserId: actor.id,
              reason,
            },
          });
          await tx.auditEvent.create({
            data: {
              actorUserId: actor.id,
              action: 'appointment.status_changed',
              targetType: 'Appointment',
              targetId: id,
              changes: { from: expectedStatus, to: status },
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Appointment status is unavailable',
      );
    }
  }
}
