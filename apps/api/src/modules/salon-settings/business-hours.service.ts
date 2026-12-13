import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { formatClockMinutes, scheduleTimezone } from '../schedule-clock';
import {
  weekdays,
  type BusinessHoursDay,
  type parseOpeningHours,
} from './business-hours.dto';

const ordered = { orderBy: { weekday: 'asc' } } as const;
type HoursRecord = BusinessHoursDay & { updatedAt: Date };

function toWeeklyHours(rows: HoursRecord[]) {
  const byDay = new Map(rows.map((row) => [row.weekday, row]));
  const revision = rows.length
    ? new Date(
        Math.max(...rows.map((row) => row.updatedAt.getTime())),
      ).toISOString()
    : null;
  return {
    timezone: scheduleTimezone,
    revision,
    days: weekdays.map((weekday) => {
      const row = byDay.get(weekday);
      return {
        weekday,
        opensAt:
          row?.opensMinute != null ? formatClockMinutes(row.opensMinute) : null,
        closesAt:
          row?.closesMinute != null
            ? formatClockMinutes(row.closesMinute)
            : null,
      };
    }),
  };
}

@Injectable()
export class BusinessHoursService {
  constructor(private readonly prisma: PrismaService) {}

  async getWeeklyHours() {
    try {
      return toWeeklyHours(
        await this.prisma.client.businessHours.findMany(ordered),
      );
    } catch {
      throw new ServiceUnavailableException(
        'Salon opening hours are unavailable',
      );
    }
  }

  async saveWeeklyHours(
    { days, revision }: ReturnType<typeof parseOpeningHours>,
    actorUserId: string,
  ) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        // Serialize changes to the weekly schedule, including the first save.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(41724, 3)::text`;
        const current = await tx.businessHours.findMany(ordered);
        const before = toWeeklyHours(current);
        if (before.revision !== revision)
          throw new ConflictException(
            'Salon opening hours changed. Reload before saving',
          );
        const byDay = new Map(current.map((row) => [row.weekday, row]));
        const changed = days.filter((day) => {
          const prior = byDay.get(day.weekday);
          return (
            !prior ||
            prior.opensMinute !== day.opensMinute ||
            prior.closesMinute !== day.closesMinute
          );
        });
        if (!changed.length) return before;

        const updatedAt = new Date(
          Math.max(Date.now(), revision ? Date.parse(revision) + 1 : 0),
        );
        for (const day of changed) {
          const row = await tx.businessHours.upsert({
            where: { weekday: day.weekday },
            create: { ...day, updatedAt },
            update: {
              opensMinute: day.opensMinute,
              closesMinute: day.closesMinute,
              updatedAt,
            },
          });
          byDay.set(row.weekday, row);
        }
        const after = toWeeklyHours([...byDay.values()]);
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'salon.business_hours.updated',
            targetType: 'BusinessHours',
            targetId: 'weekly',
            changes: {
              before: before.revision === null ? null : before.days,
              after: after.days,
            },
          },
        });
        return after;
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException(
        'Could not save salon opening hours',
      );
    }
  }
}
