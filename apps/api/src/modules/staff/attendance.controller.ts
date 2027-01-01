import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import {
  parseClockMinutes,
  parseSalonDate,
  salonClock,
  salonInstant,
} from '../schedule-clock';
import { parseStaffId } from './staff.dto';

const iso = (day: Date) => day.toISOString().slice(0, 10);
function date(value: unknown) {
  const day = parseSalonDate(value);
  if (!day || day.getUTCFullYear() < 2000 || day.getUTCFullYear() > 2099)
    throw new BadRequestException();
  return day;
}
export async function snapshot(
  tx: Prisma.TransactionClient,
  staffId: string,
  day: Date,
) {
  const staff = await tx.staff.findUnique({
    where: { id: staffId },
    select: { displayName: true, hiredOn: true, archivedAt: true },
  });
  if (!staff) throw new NotFoundException();
  const first = new Date(day);
  first.setUTCDate(1);
  const next = new Date(first);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const latest = await tx.attendanceEvent.findFirst({
    where: { staffId },
    orderBy: { revision: 'desc' },
    select: { revision: true },
  });
  const rows = await tx.attendanceEvent.findMany({
    where: { staffId, day: { gte: first, lt: next }, kind: { not: 'CLOSED' } },
    distinct: ['day'],
    orderBy: { revision: 'desc' },
    select: { day: true, kind: true, start: true, end: true },
  });
  const closed = await tx.attendanceEvent.count({
    where: { staffId, day: first, kind: 'CLOSED' },
  });
  const open = await tx.$queryRaw<
    { day: Date }[]
  >`SELECT day FROM (SELECT DISTINCT ON(day) day,kind FROM attendance_events WHERE staff_id=${staffId}::uuid AND kind <> 'CLOSED' ORDER BY day,revision DESC) d WHERE kind='OPEN' ORDER BY day`;
  return {
    ...staff,
    revision: latest?.revision ?? 0,
    closed: !!closed,
    first,
    next,
    open: open.map((r) => iso(r.day)),
    rows: rows
      .filter((r) => r.kind !== 'CLEAR')
      .map((r) => ({ ...r, day: iso(r.day) }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}
@Controller('staff/:id/attendance')
@RequireCapability('staff:manage')
export class AttendanceController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  read(@Param('id') raw: string, @Query('date') value?: string) {
    const today = iso(salonClock().date);
    return this.db.client.$transaction(
      async (tx) => ({
        today,
        ...(await snapshot(tx, parseStaffId(raw), date(value ?? today))),
      }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  @Post()
  @Header('Cache-Control', 'no-store')
  write(
    @Param('id') raw: string,
    @Body() input: Record<string, unknown>,
    @Req() req: AuthRequest,
  ) {
    const actorUserId = authenticatedSession(req).user.id,
      staffId = parseStaffId(raw);
    if (
      !input ||
      typeof input.requestId !== 'string' ||
      typeof input.action !== 'string' ||
      !['IN', 'OUT', 'WORK', 'HALF', 'LEAVE', 'CLEAR', 'CLOSED'].includes(
        input.action,
      ) ||
      !Number.isSafeInteger(input.revision)
    )
      throw new BadRequestException();
    const id = parseStaffId(input.requestId),
      action = input.action,
      day = date(input.date);
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (
      reason.length > 300 ||
      (!['IN', 'OUT'].includes(action) && !reason) ||
      (action === 'CLOSED' && input.confirmed !== true)
    )
      throw new BadRequestException();
    const digest = createHash('sha256')
      .update(JSON.stringify([actorUserId, staffId, input]))
      .digest('hex');
    return this.db.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM staff WHERE id=${staffId}::uuid FOR UPDATE`;
        const prior = await tx.attendanceEvent.findUnique({ where: { id } });
        if (prior) {
          if (prior.digest !== digest) throw new ConflictException();
          return { id, replayed: true };
        }
        const state = await snapshot(tx, staffId, day);
        const now = new Date(),
          today = salonClock(now).date;
        const row = state.rows.find((r) => r.day === iso(day));
        if (state.closed || state.revision !== input.revision)
          throw new ConflictException();
        let kind = action,
          start: Date | null = null,
          end: Date | null = null;
        if (action === 'CLOSED') {
          if (state.next > today || state.rows.some((r) => r.kind === 'OPEN'))
            throw new ConflictException();
        } else {
          if (
            action !== 'CLEAR' &&
            ((state.hiredOn && day < state.hiredOn) ||
              (state.archivedAt && day > salonClock(state.archivedAt).date))
          )
            throw new ConflictException();
          if (action === 'IN' || action === 'OUT') {
            if (+day !== +today || state.archivedAt)
              throw new ConflictException();
            if (action === 'IN') {
              if (row || state.open.length) throw new ConflictException();
              kind = 'OPEN';
              start = now;
            } else {
              if (row?.kind !== 'OPEN' || !row.start || now <= row.start)
                throw new ConflictException();
              kind = 'WORK';
              start = row.start;
              end = now;
            }
          } else if (action === 'WORK' || action === 'HALF') {
            start = salonInstant(day, parseClockMinutes(input.start));
            end = salonInstant(day, parseClockMinutes(input.end));
            if (end <= start || end > now) throw new BadRequestException();
          } else if (action === 'CLEAR' && !row) throw new ConflictException();
          else if (action === 'LEAVE' && row) throw new ConflictException();
        }
        const revision = state.revision + 1;
        await tx.attendanceEvent.create({
          data: {
            id,
            staffId,
            revision,
            day: kind === 'CLOSED' ? state.first : day,
            kind,
            start,
            end,
            digest,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'attendance.' + action,
            targetType: 'AttendanceEvent',
            targetId: id,
            reason: reason || null,
            changes: { staffId, revision, day: iso(day), kind },
          },
        });
        return { id, revision };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
