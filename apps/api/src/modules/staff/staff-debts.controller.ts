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
import { parseSalonDate, salonClock } from '../schedule-clock';
import { body, checkoutId, positiveMoney } from '../checkout/checkout.dto';

const iso = (day: Date) => day.toISOString().slice(0, 10);
export function period(value: unknown) {
  if (typeof value !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(value))
    throw new BadRequestException();
  return value;
}
export function summarize(
  debt: Prisma.StaffDebtEntryGetPayload<{ include: typeof include }>,
  through: string,
) {
  const recoveries = [
    ...debt.recoveries,
    ...debt.allocations.map((a) => ({
      id: a.draftId,
      kind: 'PAYROLL',
      amount: a.amount,
      day: a.day,
      period: a.draft.period,
      reference: 'Payroll ' + a.draft.period + ' / ' + a.draft.revision,
    })),
  ].sort((a, b) => +b.day - +a.day);
  const count = debt.months!;
  const first = new Date(debt.period + '-01T00:00:00Z');
  const cents = debt.amount.times(100);
  const base = cents.divToInt(count),
    extra = cents.mod(count).toNumber();
  let paid = new Prisma.Decimal(0);
  for (const entry of recoveries) paid = paid.plus(entry.amount);
  const balance = debt.amount.minus(paid);
  let due = new Prisma.Decimal(0);
  const schedule = Array.from({ length: count }, (_, i) => {
    const month = iso(first).slice(0, 7);
    first.setUTCMonth(first.getUTCMonth() + 1);
    const amount = base.plus(i < extra ? 1 : 0).div(100);
    const applied = Prisma.Decimal.min(amount, paid);
    paid = paid.minus(applied);
    const remaining = amount.minus(applied);
    if (month <= through) due = due.plus(remaining);
    return {
      month,
      amount: amount.toFixed(2),
      remaining: remaining.toFixed(2),
    };
  });
  const deducted = recoveries.some((r) => r.period === through);
  return {
    id: debt.id,
    kind: debt.kind,
    day: iso(debt.day),
    reference: debt.reference,
    amount: debt.amount.toFixed(2),
    balance: balance.toFixed(2),
    due: due.toFixed(2),
    deducted,
    schedule,
    recoveries: recoveries.map((r) => ({
      id: r.id,
      kind: r.kind,
      day: iso(r.day),
      period: r.period,
      amount: r.amount.toFixed(2),
      reference: r.reference,
    })),
  };
}
export const include = {
  recoveries: true,
  allocations: {
    where: { draft: { events: { none: { kind: 'REVERSED' } } } },
    include: { draft: { select: { period: true, revision: true } } },
  },
} as const;

@Controller('staff/:id/debts')
@RequireCapability('finance:manage')
export class StaffDebtsController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async read(@Param('id') raw: string, @Query('month') month?: string) {
    const today = iso(salonClock().date),
      through = period(month ?? today.slice(0, 7));
    const staff = await this.db.client.staff.findUnique({
      where: { id: checkoutId(raw) },
      select: {
        displayName: true,
        archivedAt: true,
        debtEntries: {
          where: { debtId: null },
          include,
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!staff) throw new NotFoundException();
    const items = staff.debtEntries.map((d) => summarize(d, through));
    const total = (kind: string) =>
      items
        .filter((d) => d.kind === kind)
        .reduce((sum, d) => sum.plus(d.balance), new Prisma.Decimal(0))
        .toFixed(2);
    return {
      today,
      through,
      name: staff.displayName,
      archived: !!staff.archivedAt,
      advances: total('ADVANCE'),
      loans: total('LOAN'),
      items,
    };
  }
  @Post()
  @Header('Cache-Control', 'no-store')
  async post(
    @Param('id') raw: string,
    @Body() input: unknown,
    @Req() req: AuthRequest,
  ) {
    const actorUserId = authenticatedSession(req).user.id,
      staffId = checkoutId(raw);
    const data = body(input, [
      'requestId',
      'kind',
      'amount',
      'day',
      'reference',
      'confirmed',
      'months',
      'period',
      'debtId',
      'balance',
    ]);
    const id = checkoutId(data.requestId),
      kind = data.kind,
      day = parseSalonDate(data.day);
    if (
      !day ||
      day.getUTCFullYear() < 2000 ||
      day > salonClock().date ||
      data.confirmed !== true ||
      typeof kind !== 'string' ||
      !['ADVANCE', 'LOAN', 'REPAY', 'PAYROLL'].includes(kind) ||
      typeof data.reference !== 'string'
    )
      throw new BadRequestException();
    const reference = data.reference.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._/-]{2,79}$/.test(reference))
      throw new BadRequestException();
    const amount = new Prisma.Decimal(positiveMoney(data.amount));
    const issue = kind === 'ADVANCE' || kind === 'LOAN';
    const debtId = issue ? null : checkoutId(data.debtId);
    const expected = issue ? null : positiveMoney(data.balance);
    const month = iso(day).slice(0, 7);
    const first =
      kind === 'ADVANCE'
        ? month
        : kind === 'REPAY'
          ? null
          : period(data.period);
    const months =
      kind === 'ADVANCE' ? 1 : kind === 'LOAN' ? data.months : null;
    if (
      kind === 'LOAN' &&
      (typeof months !== 'number' ||
        !Number.isInteger(months) ||
        months < 1 ||
        months > 120 ||
        amount.times(100).lt(months) ||
        first! < month)
    )
      throw new BadRequestException();
    if (kind === 'PAYROLL' && first! > month) throw new BadRequestException();
    const entry = {
      id,
      staffId,
      kind,
      day,
      reference,
      amount,
      debtId,
      period: first,
      months: typeof months === 'number' ? months : null,
    };
    const digest = createHash('sha256')
      .update(JSON.stringify({ actorUserId, entry, expected }))
      .digest('hex');
    try {
      return await this.db.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM staff WHERE id=${staffId}::uuid FOR UPDATE`;
          const prior = await tx.staffDebtEntry.findUnique({ where: { id } });
          if (prior) {
            if (prior.digest !== digest) throw new ConflictException();
            return { id, replayed: true };
          }
          const employee = await tx.staff.findUnique({
            where: { id: staffId },
          });
          if (!employee) throw new NotFoundException();
          if (
            kind === 'PAYROLL' &&
            (await tx.payrollDraft.findFirst({
              where: {
                staffId,
                period: first!,
                AND: [
                  { events: { some: { kind: 'APPROVED' } } },
                  { events: { none: { kind: 'REVERSED' } } },
                ],
              },
            }))
          )
            throw new ConflictException();
          if (debtId) {
            const debt = await tx.staffDebtEntry.findFirst({
              where: { id: debtId, staffId, debtId: null },
              include,
            });
            if (!debt) throw new NotFoundException();
            const status = summarize(debt, first ?? month);
            if (
              day < debt.day ||
              status.balance !== expected ||
              amount.gt(status.balance) ||
              (kind === 'PAYROLL' && (status.deducted || amount.gt(status.due)))
            )
              throw new ConflictException();
          } else if (
            employee.archivedAt ||
            (employee.hiredOn && day < employee.hiredOn)
          )
            throw new ConflictException();
          await tx.staffDebtEntry.create({ data: { ...entry, digest } });
          await tx.auditEvent.create({
            data: {
              actorUserId,
              action: 'staff.debt.' + kind,
              targetType: 'StaffDebtEntry',
              targetId: id,
              changes: {
                staffId,
                debtId,
                kind,
                day: iso(day),
                period: first,
                amount: amount.toFixed(2),
              },
            },
          });
          return { id };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException();
      throw error;
    }
  }
}
