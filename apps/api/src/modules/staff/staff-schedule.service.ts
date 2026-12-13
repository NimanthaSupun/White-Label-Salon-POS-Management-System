import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import {
  salonToday,
  scheduleTimezone,
  weekdayDate,
  type parseScheduleCreate,
} from './staff-schedule.dto';

const scheduleSelect = {
  id: true,
  weekday: true,
  startMinute: true,
  endMinute: true,
  effectiveFrom: true,
  effectiveTo: true,
  cancelledAt: true,
  updatedAt: true,
} as const;
type Schedule = Prisma.StaffScheduleGetPayload<{
  select: typeof scheduleSelect;
}>;
type ScheduleChange =
  | { type: 'end'; revision: string; effectiveTo: Date }
  | { type: 'cancel'; revision: string };

function dateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function timeString(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

function scheduleFields(row: Schedule) {
  return {
    weekday: row.weekday,
    startsAt: timeString(row.startMinute),
    endsAt: timeString(row.endMinute),
    effectiveFrom: dateString(row.effectiveFrom),
    effectiveTo: row.effectiveTo ? dateString(row.effectiveTo) : null,
  };
}

function status(row: Schedule, today: Date) {
  if (row.cancelledAt) return 'cancelled';
  if (weekdayDate(row.effectiveFrom, row.weekday, 1) > today) return 'upcoming';
  if (row.effectiveTo && weekdayDate(row.effectiveTo, row.weekday, -1) < today)
    return 'ended';
  return 'current';
}

function scheduleConflict(code: string, message: string) {
  return new ConflictException({ code, message });
}

function isExclusionViolation(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const meta = error.meta as
    { driverAdapterError?: { cause?: { code?: string } } } | undefined;
  return meta?.driverAdapterError?.cause?.code === '23P01';
}

@Injectable()
export class StaffScheduleService {
  constructor(private readonly prisma: PrismaService) {}

  async list(staffId: string) {
    try {
      const staff = await this.prisma.client.staff.findUnique({
        where: { id: staffId },
        select: {
          archivedAt: true,
          schedules: {
            select: scheduleSelect,
            orderBy: [
              { weekday: 'asc' },
              { startMinute: 'asc' },
              { effectiveFrom: 'desc' },
              { id: 'asc' },
            ],
          },
        },
      });
      if (!staff) throw new NotFoundException('Staff profile not found');
      const today = salonToday();
      return {
        today: dateString(today),
        timezone: scheduleTimezone,
        entries: staff.schedules.map((row) => {
          const state = status(row, today);
          return {
            id: row.id,
            ...scheduleFields(row),
            revision: row.updatedAt.toISOString(),
            state,
            canEnd:
              !staff.archivedAt &&
              (state === 'current' || state === 'upcoming') &&
              (!row.effectiveTo || row.effectiveTo > today),
            canCancel: !staff.archivedAt && state === 'upcoming',
          };
        }),
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Working hours are unavailable');
    }
  }

  async create(
    staffId: string,
    fields: ReturnType<typeof parseScheduleCreate>,
    actorUserId: string,
  ) {
    try {
      await this.prisma.client.$transaction(async (tx) => {
        await this.lockEditableStaff(tx, staffId);
        const row = await tx.staffSchedule.create({
          data: { staffId, ...fields },
          select: scheduleSelect,
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'staff.schedule_created',
            targetType: 'StaffSchedule',
            targetId: row.id,
            changes: { staffId, after: scheduleFields(row) },
          },
        });
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (isExclusionViolation(error)) {
        throw scheduleConflict(
          'schedule_overlap',
          'These hours overlap another block for this staff member',
        );
      }
      throw new ServiceUnavailableException('Could not add the working hours');
    }
  }

  async change(
    staffId: string,
    scheduleId: string,
    change: ScheduleChange,
    actorUserId: string,
  ) {
    try {
      await this.prisma.client.$transaction(async (tx) => {
        await this.lockEditableStaff(tx, staffId);
        const current = await tx.staffSchedule.findUnique({
          where: { id: scheduleId, staffId },
          select: scheduleSelect,
        });
        if (!current)
          throw new NotFoundException('Working hours block not found');
        if (change.type === 'cancel' && current.cancelledAt) return;
        if (
          change.type === 'end' &&
          !current.cancelledAt &&
          current.effectiveTo?.getTime() === change.effectiveTo.getTime()
        )
          return;
        if (current.updatedAt.toISOString() !== change.revision) {
          throw scheduleConflict(
            'schedule_stale',
            'Reload the working hours before making a change',
          );
        }

        const today = salonToday();
        const state = status(current, today);
        if (state === 'ended' || state === 'cancelled')
          throw scheduleConflict(
            'schedule_closed',
            'This working hours block is already closed',
          );
        if (change.type === 'cancel' && state !== 'upcoming')
          throw scheduleConflict(
            'schedule_started',
            'Only upcoming blocks can be cancelled',
          );
        if (
          change.type === 'end' &&
          (change.effectiveTo < today ||
            change.effectiveTo <
              weekdayDate(current.effectiveFrom, current.weekday, 1) ||
            (current.effectiveTo && change.effectiveTo > current.effectiveTo))
        ) {
          throw new BadRequestException({
            code: 'schedule_end_date',
            message:
              'Choose an end date that keeps past hours and falls within this block',
          });
        }

        const updatedAt = new Date(
          Math.max(Date.now(), current.updatedAt.getTime() + 1),
        );
        const fields =
          change.type === 'cancel'
            ? { cancelledAt: updatedAt }
            : { effectiveTo: change.effectiveTo };
        const updated = await tx.staffSchedule.update({
          where: { id: scheduleId },
          data: { ...fields, updatedAt },
          select: scheduleSelect,
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action:
              change.type === 'cancel'
                ? 'staff.schedule_cancelled'
                : 'staff.schedule_ended',
            targetType: 'StaffSchedule',
            targetId: scheduleId,
            changes: {
              staffId,
              before: scheduleFields(current),
              after: scheduleFields(updated),
            },
          },
        });
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Could not update the working hours',
      );
    }
  }

  private async lockEditableStaff(
    tx: Prisma.TransactionClient,
    staffId: string,
  ) {
    const [staff] = await tx.$queryRaw<{ archivedAt: Date | null }[]>`
      SELECT "archived_at" AS "archivedAt" FROM "staff"
      WHERE "id" = ${staffId}::uuid FOR UPDATE
    `;
    if (!staff) throw new NotFoundException('Staff profile not found');
    if (staff.archivedAt)
      throw scheduleConflict(
        'staff_archived',
        'This staff profile is archived',
      );
  }
}
