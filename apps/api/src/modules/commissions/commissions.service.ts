import { exportLimit, mime } from '../finance/sales-export';
import { commissionPdf, commissionSheet } from './commission-export';
import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  PayloadTooLargeException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { salonClock, salonInstant } from '../schedule-clock';
import { saleNumber } from '../checkout/sale-amounts';
import type { readReportPeriod, readPeriod, readRule } from './commissions.dto';

type Tx = Prisma.TransactionClient;
type Period = ReturnType<typeof readPeriod>;
const isolation = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
};
const ruleFields = {
  id: true,
  channel: true,
  target: true,
  label: true,
  method: true,
  rate: true,
  effectiveAt: true,
};
async function choices(tx: Tx) {
  const staff = await tx.staff.findMany({
    where: { archivedAt: null },
    select: { id: true, displayName: true, employeeCode: true },
    orderBy: { displayName: 'asc' },
  });
  const grades = await tx.staffGrade.findMany({
    where: { archivedAt: null },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  const services = await tx.service.findMany({
    where: { active: true },
    select: { id: true, name: true, code: true },
    orderBy: { name: 'asc' },
  });
  const products = await tx.product.findMany({
    where: { active: true },
    select: { id: true, name: true, sku: true },
    orderBy: { name: 'asc' },
  });
  const categories = await tx.serviceCategory.findMany({
    where: { active: true },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  const retail = await tx.productCategory.findMany({
    where: { active: true },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  const shared = [
    { target: 'DEFAULT', label: 'Salon default' },
    ...staff.map((s) => ({
      target: 'STAFF:' + s.id,
      label: 'Staff · ' + s.displayName + ' · ' + s.employeeCode,
    })),
    ...grades.map((g) => ({
      target: 'GRADE:' + g.id,
      label: 'Grade · ' + g.name,
    })),
  ];
  const category = (c: { id: string; name: string }) => ({
    target: 'CATEGORY:' + c.id,
    label: 'Category · ' + c.name,
  });
  return {
    SERVICE: [
      ...shared,
      ...services.map((v) => ({
        target: 'ITEM:' + v.id,
        label: 'Service · ' + v.name + ' · ' + v.code,
      })),
      ...categories.map(category),
    ],
    RETAIL: [
      ...shared,
      ...products.map((v) => ({
        target: 'ITEM:' + v.id,
        label: 'Product · ' + v.name + ' · ' + v.sku,
      })),
      ...retail.map(category),
    ],
  };
}

async function totals(tx: Tx, where: Prisma.CommissionEntryWhereInput) {
  const groups = await tx.commissionEntry.groupBy({
    by: ['channel', 'decision'],
    where,
    _sum: { amount: true },
    _count: true,
  });
  const zero = new Prisma.Decimal(0);
  let service = zero,
    retail = zero,
    corrections = zero,
    exceptions = 0;
  for (const g of groups) {
    const amount = g._sum.amount ?? zero;
    if (g.decision === 'REVERSED') corrections = corrections.plus(amount);
    else if (g.decision !== 'APPLIED') exceptions += g._count;
    else if (g.channel === 'SERVICE') service = service.plus(amount);
    else retail = retail.plus(amount);
  }
  return {
    exceptions,
    earnings: {
      service: service.toFixed(2),
      retail: retail.toFixed(2),
      corrections: corrections.toFixed(2),
      net: service.plus(retail).plus(corrections).toFixed(2),
    },
  };
}
@Injectable()
export class CommissionsService {
  constructor(private readonly prisma: PrismaService) {}
  rules() {
    return this.prisma.client.$transaction(async (tx) => {
      const options = await choices(tx);
      const rules = await tx.commissionRule.findMany({
        select: ruleFields,
        orderBy: [{ effectiveAt: 'desc' }, { id: 'desc' }],
      });
      const now = new Date();
      const seen = new Set<string>();
      return {
        options,
        today: salonClock(now).date.toISOString().slice(0, 10),
        version: rules.length,
        rules: rules.map((r) => {
          const key = r.channel + r.target;
          const state =
            r.effectiveAt > now
              ? 'Scheduled'
              : seen.has(key)
                ? 'Past'
                : 'Current';
          if (state === 'Current') seen.add(key);
          return { ...r, state };
        }),
      };
    }, isolation);
  }
  async publish(input: ReturnType<typeof readRule>, actorId: string) {
    const { id, channel, target, method, rate, date, version } = input;
    const digest = createHash('sha256')
      .update(JSON.stringify([input, actorId]))
      .digest('hex');
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await tx.$executeRaw`LOCK TABLE commission_rules IN SHARE ROW EXCLUSIVE MODE`;
        const existing = await tx.commissionRule.findUnique({ where: { id } });
        if (existing) {
          if (existing.digest !== digest)
            throw new ConflictException('Request already used');
          return { id };
        }
        const now = new Date(),
          today = salonClock(now).date;
        if (date < today)
          throw new BadRequestException('Cannot backdate a rule');
        const effectiveAt =
          date.getTime() === today.getTime() ? now : salonInstant(date, 0);
        if ((await tx.commissionRule.count()) !== version)
          throw new ConflictException('Rule list changed');
        if (target.startsWith('GRADE:'))
          await tx.$queryRaw`SELECT id FROM staff_grades WHERE id=${target.slice(6)}::uuid FOR SHARE`;
        const options = await choices(tx);
        const choice = options[channel as keyof typeof options].find(
          (o) => o.target === target,
        );
        if (!choice)
          throw new BadRequestException('Choose an active commission target');
        const [scope, key] = target.split(':');
        const service = channel === 'SERVICE';
        await tx.commissionRule.create({
          data: {
            id,
            digest,
            actorId,
            channel,
            target,
            label: choice.label,
            method,
            rate,
            effectiveAt,
            staffId: scope === 'STAFF' ? key : null,
            gradeId: scope === 'GRADE' ? key : null,
            serviceId: scope === 'ITEM' && service ? key : null,
            productId: scope === 'ITEM' && !service ? key : null,
            serviceCategoryId: scope === 'CATEGORY' && service ? key : null,
            productCategoryId: scope === 'CATEGORY' && !service ? key : null,
          },
        });
        await tx.auditEvent.create({
          data: {
            action: 'commission.rule_published',
            actorUserId: actorId,
            targetType: 'CommissionRule',
            targetId: id,
            changes: {
              channel,
              target,
              method,
              rate,
              effectiveAt: effectiveAt.toISOString(),
            },
          },
        });
        return { id };
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException('Rule already scheduled');
      throw new ServiceUnavailableException(
        'Review rule history before retrying',
      );
    }
  }
  own({ from, to, occurredAt }: Period, userId: string) {
    return this.prisma.client.$transaction(async (tx) => {
      const staff = await tx.staff.findUnique({
        where: { userId, archivedAt: null },
        select: { id: true },
      });
      if (!staff) throw new ForbiddenException('Active staff profile required');
      const { earnings } = await totals(tx, { staffId: staff.id, occurredAt });
      return { from, to, earnings };
    }, isolation);
  }
  async download(
    period: ReturnType<typeof readReportPeriod>,
    format: 'pdf' | 'xlsx',
    actorUserId: string,
  ) {
    const report = await this.report(period, exportLimit);
    if (report.hasNext)
      throw new PayloadTooLargeException(
        'Narrow the dates or select a staff member',
      );
    const file =
      format === 'pdf'
        ? await commissionPdf(report)
        : await commissionSheet(report);
    await this.prisma.client.auditEvent.create({
      data: {
        actorUserId,
        action: 'report.commissions_export',
        targetType: 'CommissionReport',
        targetId: randomUUID(),
        changes: {
          format,
          from: report.from,
          to: report.to,
          staffId: period.staffId ?? null,
          cutoff: report.cutoff.toISOString(),
          rows: report.items.length,
        },
      },
    });
    return {
      file,
      type: mime[format],
      name: 'commissions-' + report.from + '-' + report.to + '.' + format,
    };
  }
  report(
    {
      from,
      to,
      occurredAt,
      staffId,
      page,
      cutoff,
    }: ReturnType<typeof readReportPeriod>,
    limit = 20,
  ) {
    return this.prisma.client.$transaction(async (tx) => {
      const where = { staffId, occurredAt };
      const summary = await totals(tx, where);
      const staff = await tx.staff.findMany({
        select: { id: true, displayName: true, employeeCode: true },
        orderBy: { displayName: 'asc' },
      });
      const selected = staffId
        ? staff.find((person) => person.id === staffId)
        : null;
      if (staffId && !selected)
        throw new BadRequestException('Unknown staff member');
      const source = {
        select: {
          saleId: true,
          staffNameSnapshot: true,
          nameSnapshot: true,
          sale: { select: { receiptNumber: true } },
        },
      };
      const entries = await tx.commissionEntry.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit + 1,
        select: {
          id: true,
          occurredAt: true,
          channel: true,
          staffId: true,
          decision: true,
          quantity: true,
          basis: true,
          amount: true,
          rule: { select: ruleFields },
          line: source,
          reversalLine: {
            select: {
              reversalId: true,
              line: source,
              reversal: { select: { kind: true } },
            },
          },
        },
      });
      return {
        ...summary,
        from,
        to,
        page,
        staff,
        cutoff,
        selected: selected
          ? selected.displayName + ' / ' + selected.employeeCode
          : 'All staff',
        hasNext: entries.length > limit,
        items: entries
          .slice(0, limit)
          .map(({ line, reversalLine, amount, basis, ...entry }) => {
            const l = line ?? reversalLine!.line;
            return {
              ...entry,
              amount: amount.toFixed(2),
              basis: basis.toFixed(2),
              saleId: l.saleId,
              receipt: saleNumber(l.sale.receiptNumber),
              staffName: l.staffNameSnapshot,
              item: l.nameSnapshot,
              reversalId: reversalLine?.reversalId,
              correction: reversalLine?.reversal.kind,
            };
          }),
      };
    }, isolation);
  }
}
