import { isDeepStrictEqual } from 'node:util';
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
  StreamableFile,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { salonClock, salonInstant } from '../schedule-clock';
import { body, checkoutId } from '../checkout/checkout.dto';
import { snapshot } from './attendance.controller';
import { period, summarize, include } from './staff-debts.controller';

const active = {
  AND: [
    { events: { some: { kind: 'APPROVED' } } },
    { events: { none: { kind: 'REVERSED' } } },
  ],
};
function status(events: { kind: string }[]) {
  return (
    ['REVERSED', 'PAID', 'APPROVED'].find((kind) =>
      events.some((e) => e.kind === kind),
    ) ?? 'DRAFT'
  );
}
const fields = [
  'basic',
  'allowances',
  'overtime',
  'noPay',
  'apit',
  'epfBase',
  'etfBase',
  'employeeRate',
  'employerRate',
  'etfRate',
] as const;
type Inputs = Record<(typeof fields)[number], string>;
const D = Prisma.Decimal;
function inputs(raw: unknown) {
  const values = body(raw, [...fields]);
  const parsed = {} as Inputs;
  for (const k of fields) {
    const value = values[k];
    if (
      typeof value !== 'string' ||
      !/^\d{1,12}(\.\d{1,2})?$/.test(value) ||
      (k.endsWith('Rate') && new D(value).gt(100))
    )
      throw new BadRequestException();
    parsed[k] = new D(value).toFixed(2);
  }
  return parsed;
}
function moneyInput(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,12}(\.\d{1,2})?$/.test(value))
    throw new BadRequestException();
  return new D(value).toFixed(2);
}
function effective(
  tx: Prisma.TransactionClient,
  staffId: string,
  month: string,
) {
  return tx.salaryTerm.findFirst({
    where: { staffId, period: { lte: month } },
    orderBy: [{ period: 'desc' }, { revision: 'desc' }],
  });
}
async function calculate(
  tx: Prisma.TransactionClient,
  staffId: string,
  month: string,
  p: Inputs,
) {
  const a = await snapshot(tx, staffId, new Date(month + '-01T00:00:00Z'));
  if (
    !a.closed ||
    a.rows.some((r) => r.kind === 'OPEN') ||
    (a.hiredOn && a.hiredOn >= a.next) ||
    (a.archivedAt && a.archivedAt < salonInstant(a.first, 0))
  )
    throw new ConflictException();
  const salary = await effective(tx, staffId, month);
  if (
    salary &&
    (!salary.basic.eq(p.basic) || !salary.allowances.eq(p.allowances))
  )
    throw new ConflictException();
  const events = await tx.commissionEntry.findMany({
    where: {
      staffId,
      occurredAt: {
        gte: salonInstant(a.first, 0),
        lt: salonInstant(a.next, 0),
      },
    },
    select: { id: true, amount: true },
    orderBy: { id: 'asc' },
  });
  const commission = events.reduce((s, e) => s.plus(e.amount), new D(0));
  const debts = await tx.staffDebtEntry.findMany({
    where: { staffId, debtId: null, day: { lt: a.next } },
    include,
    orderBy: { id: 'asc' },
  });
  const sources = debts.map((d) => {
    const status = summarize(d, month);
    return {
      id: d.id,
      kind: d.kind,
      balance: status.balance,
      alreadyRecorded: status.deducted,
      proposed: status.deducted ? '0.00' : status.due,
      recoveries: status.recoveries.map((r) => r.id).sort(),
    };
  });
  const sum = (kind: string) =>
    sources
      .filter((d) => d.kind === kind)
      .reduce((s, d) => s.plus(d.proposed), new D(0));
  const advances = sum('ADVANCE'),
    loans = sum('LOAN');
  const gross = new D(p.basic)
    .plus(p.allowances)
    .plus(p.overtime)
    .plus(commission);
  const contribution = (base: string, rate: string) =>
    new D(base).times(rate).div(100).toDecimalPlaces(2, D.ROUND_HALF_UP);
  const employee = contribution(p.epfBase, p.employeeRate),
    employer = contribution(p.epfBase, p.employerRate),
    etf = contribution(p.etfBase, p.etfRate);
  const deductions = employee
    .plus(p.noPay)
    .plus(p.apit)
    .plus(advances)
    .plus(loans);
  const net = gross.minus(deductions);
  if (net.isNegative()) throw new BadRequestException('Negative net pay');
  const lines = [
    ['Basic salary', p.basic],
    ['Allowances', p.allowances],
    ['Overtime', p.overtime],
    ['Commission', commission.toFixed(2)],
    ['Gross earnings', gross.toFixed(2)],
    ['Employee EPF', employee.toFixed(2)],
    ['Salary advances', advances.toFixed(2)],
    ['Loan installments', loans.toFixed(2)],
    ['No-pay deduction', p.noPay],
    ['APIT', p.apit],
    ['Total deductions', deductions.toFixed(2)],
    ['Net pay', net.toFixed(2)],
    ['Employer EPF', employer.toFixed(2)],
    ['Employer ETF', etf.toFixed(2)],
    ['Employer cost', gross.minus(p.noPay).plus(employer).plus(etf).toFixed(2)],
  ];
  return {
    name: a.displayName,
    inputs: p,
    ...(salary ? { salaryId: salary.id } : {}),
    lines,
    attendance: a.rows.map((r) => ({
      ...r,
      start: r.start?.toISOString() ?? null,
      end: r.end?.toISOString() ?? null,
    })),
    commissions: events.map((e) => ({ id: e.id, amount: e.amount.toFixed(2) })),
    sources,
  };
}
type Summary = Awaited<ReturnType<typeof calculate>>;
async function salaryDefaults(
  tx: Prisma.TransactionClient,
  staffId: string,
  month: string,
) {
  const term = await effective(tx, staffId, month);
  if (term)
    return {
      id: term.id,
      month: term.period,
      basic: term.basic.toFixed(2),
      allowances: term.allowances.toFixed(2),
    };
  const prior = await tx.payrollDraft.findFirst({
    where: { staffId, period: { lt: month }, ...active },
    orderBy: { period: 'desc' },
  });
  if (!prior) return null;
  const { basic, allowances } = (prior.snapshot as unknown as Summary).inputs;
  return { month: prior.period, basic, allowances };
}
export function paidPayslip(row: {
  snapshot: Prisma.JsonValue;
  period: string;
  revision: number;
}) {
  return pdf(
    row.snapshot as unknown as Summary,
    row.period,
    row.revision,
    'PAID',
  );
}
async function pdf(
  value: Summary,
  month: string,
  revision: number,
  state: string,
) {
  const { default: PDF } = await import('pdfkit');
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDF({ size: 'A4', margin: 52 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc
      .fontSize(18)
      .text(state === 'PAID' ? 'PAYSLIP / Paid' : state + ' / Payroll review')
      .moveDown();
    doc
      .fontSize(12)
      .text(month + '   /   Revision ' + revision + '   /   LKR')
      .text(value.name)
      .moveDown();
    for (const [label, amount] of value.lines) {
      const y = doc.y;
      doc.text(label, 52, y);
      doc.text(amount, 300, y, { width: 185, align: 'right' });
      doc.moveDown(0.5);
    }
    const p = value.inputs;
    doc
      .fontSize(10)
      .text(
        'EPF base ' +
          p.epfBase +
          '   Employee ' +
          p.employeeRate +
          '%   Employer ' +
          p.employerRate +
          '%',
        52,
        doc.y + 12,
      );
    doc.text('ETF base ' + p.etfBase + '   Employer ' + p.etfRate + '%');
    doc
      .moveDown()
      .text(
        state === 'DRAFT'
          ? 'Private calculation only. No payment, posting or statutory filing.'
          : state === 'REVERSED'
            ? 'Reversed. Invalid for payment.'
            : state === 'PAID'
              ? 'Payment recorded externally. Private employee copy.'
              : 'Approved. Payment pending.',
      );
    doc.end();
  });
}
@Controller('staff/:id/payroll')
@RequireCapability('finance:manage')
export class PayrollController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(
    @Param('id') raw: string,
    @Query('month') m: unknown,
    @Req() req: AuthRequest,
  ) {
    const staffId = checkoutId(raw),
      actorUserId = authenticatedSession(req).user.id;
    const day = salonClock().date;
    day.setUTCDate(1);
    day.setUTCMonth(day.getUTCMonth() - 1);
    const month = period(m ?? day.toISOString().slice(0, 7));
    return this.db.client.$transaction(
      async (tx) => {
        const a = await snapshot(
          tx,
          staffId,
          new Date(month + '-01T00:00:00Z'),
        );
        const latest = await tx.payrollDraft.findFirst({
          where: { staffId, period: month },
          orderBy: { revision: 'desc' },
          select: {
            id: true,
            revision: true,
            createdAt: true,
            snapshot: true,
            events: {
              select: {
                kind: true,
                reference: true,
                reason: true,
                createdAt: true,
              },
            },
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'payroll.read',
            targetType: 'Staff',
            targetId: staffId,
            changes: { month },
          },
        });
        return {
          name: a.displayName,
          month,
          closed: a.closed,
          days: a.rows.map((r) => ({ day: r.day, kind: r.kind })),
          latest: latest ? { ...latest, status: status(latest.events) } : null,
          defaults: await salaryDefaults(tx, staffId, month),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  @Post()
  @Header('Cache-Control', 'private, no-store')
  save(
    @Param('id') raw: string,
    @Body() input: unknown,
    @Req() req: AuthRequest,
  ) {
    const staffId = checkoutId(raw),
      actorUserId = authenticatedSession(req).user.id;
    const data = body(input, ['requestId', 'month', 'revision', 'values']);
    const id = checkoutId(data.requestId),
      month = period(data.month),
      p = inputs(data.values);
    if (!Number.isSafeInteger(data.revision)) throw new BadRequestException();
    const digest = createHash('sha256')
      .update(JSON.stringify([staffId, actorUserId, month, p, data.revision]))
      .digest('hex');
    return this.db.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM staff WHERE id=${staffId}::uuid FOR UPDATE`;
        const prior = await tx.payrollDraft.findUnique({ where: { id } });
        if (prior) {
          if (prior.digest !== digest) throw new ConflictException();
          return { id, replayed: true };
        }
        const last = await tx.payrollDraft.findFirst({
          where: { staffId, period: month },
          orderBy: { revision: 'desc' },
          select: { revision: true, events: { select: { kind: true } } },
        });
        if (last && ['PAID', 'APPROVED'].includes(status(last.events)))
          throw new ConflictException();
        const revision = (last?.revision ?? 0) + 1;
        if (data.revision !== revision - 1) throw new ConflictException();
        const value = await calculate(tx, staffId, month, p);
        await tx.payrollDraft.create({
          data: {
            id,
            staffId,
            period: month,
            revision,
            digest,
            snapshot: value,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'payroll.calculate',
            targetType: 'PayrollDraft',
            targetId: id,
            changes: { staffId, month, revision },
          },
        });
        return { id, revision };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  @Post('salary')
  @Header('Cache-Control', 'private, no-store')
  salary(
    @Param('id') raw: string,
    @Body() input: unknown,
    @Req() req: AuthRequest,
  ) {
    const staffId = checkoutId(raw),
      actorUserId = authenticatedSession(req).user.id;
    const data = body(input, [
      'requestId',
      'month',
      'basic',
      'allowances',
      'previous',
      'confirmed',
    ]);
    const id = checkoutId(data.requestId),
      month = period(data.month);
    const previous = data.previous === null ? null : checkoutId(data.previous);
    if (data.confirmed !== true) throw new BadRequestException();
    const basic = moneyInput(data.basic),
      allowances = moneyInput(data.allowances);
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          staffId,
          actorUserId,
          month,
          basic,
          allowances,
          previous,
        ]),
      )
      .digest('hex');
    return this.db.client.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM staff WHERE id=${staffId}::uuid FOR UPDATE`;
        const prior = await tx.salaryTerm.findUnique({ where: { id } });
        if (prior) {
          if (prior.digest !== digest) throw new ConflictException();
          return { id, replayed: true };
        }
        const person = await tx.staff.findUnique({ where: { id: staffId } });
        if (!person) throw new NotFoundException();
        const current = await effective(tx, staffId, month);
        if (
          person.archivedAt ||
          (current?.id ?? null) !== previous ||
          (await tx.payrollDraft.count({
            where: { staffId, period: { gte: month }, ...active },
          }))
        )
          throw new ConflictException();
        const revision = current?.period === month ? current.revision + 1 : 1;
        await tx.salaryTerm.create({
          data: {
            id,
            staffId,
            period: month,
            basic,
            allowances,
            revision,
            digest,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'payroll.salary',
            targetType: 'SalaryTerm',
            targetId: id,
            changes: { staffId, month, revision },
          },
        });
        return { id };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  @Post(':draft/action')
  @Header('Cache-Control', 'private, no-store')
  async action(
    @Param('id') raw: string,
    @Param('draft') draft: string,
    @Body() input: unknown,
    @Req() req: AuthRequest,
  ) {
    const staffId = checkoutId(raw),
      draftId = checkoutId(draft),
      actorUserId = authenticatedSession(req).user.id;
    const data = body(input, [
      'requestId',
      'action',
      'confirmed',
      'verified',
      'reference',
      'amount',
      'reason',
    ]);
    const id = checkoutId(data.requestId),
      kind = data.action;
    if (
      data.confirmed !== true ||
      typeof kind !== 'string' ||
      !['APPROVED', 'PAID', 'REVERSED'].includes(kind)
    )
      throw new BadRequestException();
    const reason =
      kind === 'REVERSED' && typeof data.reason === 'string'
        ? data.reason.trim()
        : null;
    const reference =
      kind === 'PAID' && typeof data.reference === 'string'
        ? data.reference.trim().toUpperCase()
        : null;
    if (
      (kind === 'APPROVED' && data.verified !== true) ||
      (kind === 'REVERSED' && (!reason || reason.length > 300)) ||
      (kind === 'PAID' &&
        (!reference ||
          !/^[A-Z0-9][A-Z0-9._/-]{2,79}$/.test(reference) ||
          typeof data.amount !== 'string' ||
          !/^\d{1,15}(\.\d{1,2})?$/.test(data.amount)))
    )
      throw new BadRequestException();
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          staffId,
          draftId,
          actorUserId,
          kind,
          reason,
          reference,
          data.amount,
        ]),
      )
      .digest('hex');
    try {
      return await this.db.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM staff WHERE id=${staffId}::uuid FOR UPDATE`;
          const prior = await tx.payrollEvent.findUnique({ where: { id } });
          if (prior) {
            if (prior.digest !== digest) throw new ConflictException();
            return { id, replayed: true };
          }
          const row = await tx.payrollDraft.findFirst({
            where: { id: draftId, staffId },
            include: { events: true },
          });
          if (!row) throw new NotFoundException();
          const month = row.period;
          const state = status(row.events);
          if (
            state !== (kind === 'APPROVED' ? 'DRAFT' : 'APPROVED') ||
            (await tx.payrollDraft.count({
              where: { staffId, period: month, revision: { gt: row.revision } },
            }))
          )
            throw new ConflictException();
          const value = row.snapshot as unknown as Summary;
          if (kind === 'APPROVED') {
            if (
              value.sources.some((s) => s.alreadyRecorded) ||
              !isDeepStrictEqual(
                await calculate(tx, staffId, month, value.inputs),
                value,
              )
            )
              throw new ConflictException();
            for (const source of value.sources) {
              if (new D(source.proposed).gt(0))
                await tx.payrollAllocation.create({
                  data: {
                    draftId,
                    debtId: source.id,
                    amount: source.proposed,
                    day: salonClock().date,
                  },
                });
            }
          }
          if (
            kind === 'PAID' &&
            !new D(String(data.amount)).equals(
              (Object.fromEntries(value.lines) as Record<string, string>)[
                'Net pay'
              ],
            )
          )
            throw new ConflictException();
          await tx.payrollEvent.create({
            data: { id, draftId, kind, reference, reason, digest },
          });
          await tx.auditEvent.create({
            data: {
              actorUserId,
              action: 'payroll.' + kind,
              targetType: 'PayrollDraft',
              targetId: draftId,
              reason,
              changes: {
                staffId,
                month,
                eventId: id,
                verified: kind === 'APPROVED',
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
  @Get('contributions')
  @Header('Cache-Control', 'private, no-store')
  async contributions(
    @Param('id') raw: string,
    @Query('month') m: unknown,
    @Req() req: AuthRequest,
  ) {
    const month = period(m),
      actorUserId = authenticatedSession(req).user.id;
    checkoutId(raw);
    const rows = await this.db.client.payrollDraft.findMany({
      where: { period: month, ...active },
      orderBy: { staffId: 'asc' },
      select: { snapshot: true, revision: true, staffId: true },
    });
    const totals = { employee: new D(0), employer: new D(0), etf: new D(0) };
    const items = rows.map((row) => {
      const value = row.snapshot as unknown as Summary;
      const lines = Object.fromEntries(value.lines) as Record<string, string>;
      const employee = lines['Employee EPF'],
        employer = lines['Employer EPF'],
        etf = lines['Employer ETF'];
      totals.employee = totals.employee.plus(employee);
      totals.employer = totals.employer.plus(employer);
      totals.etf = totals.etf.plus(etf);
      return {
        staffId: row.staffId,
        name: value.name,
        employee,
        employer,
        etf,
      };
    });
    await this.db.client.auditEvent.create({
      data: {
        actorUserId,
        action: 'payroll.contributions',
        targetType: 'PayrollPeriod',
        targetId: month,
      },
    });
    return {
      items,
      employee: totals.employee.toFixed(2),
      employer: totals.employer.toFixed(2),
      etf: totals.etf.toFixed(2),
    };
  }
  @Post(':draft/pdf')
  @Header('Cache-Control', 'private, no-store')
  async export(
    @Param('id') raw: string,
    @Param('draft') draft: string,
    @Req() req: AuthRequest,
  ) {
    const staffId = checkoutId(raw),
      id = checkoutId(draft),
      actorUserId = authenticatedSession(req).user.id;
    const row = await this.db.client.payrollDraft.findFirst({
      where: { staffId, id },
      include: { events: true },
    });
    if (!row) throw new NotFoundException();
    const file = await pdf(
      row.snapshot as unknown as Summary,
      row.period,
      row.revision,
      status(row.events),
    );
    await this.db.client.auditEvent.create({
      data: {
        actorUserId,
        action: 'payroll.export',
        targetType: 'PayrollDraft',
        targetId: id,
      },
    });
    return new StreamableFile(file, {
      type: 'application/pdf',
      disposition:
        'attachment; filename="' +
        status(row.events) +
        '-' +
        row.period +
        '.pdf"',
    });
  }
}
