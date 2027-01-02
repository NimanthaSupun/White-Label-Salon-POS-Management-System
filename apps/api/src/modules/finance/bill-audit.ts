import type { Prisma } from '../../generated/prisma/client';
import { saleNumber } from '../checkout/sale-amounts';
import { scheduleTimezone } from '../schedule-clock';
import { invalid } from './finance.dto';
import { reportRange } from './sales-report';

export function auditFilters({ audit, ...query }: Record<string, unknown>) {
  if (audit !== 'voids' && audit !== 'discounts') invalid('Unknown bill audit');
  return { ...reportRange(query), audit };
}

const operator = { select: { email: true } };
const original = {
  id: true,
  receiptNumber: true,
  postedAt: true,
  postedBy: operator,
  total: true,
} as const;

export async function billAudit(
  tx: Prisma.TransactionClient,
  range: ReturnType<typeof auditFilters>,
  limit = 20,
) {
  const { audit, from, to, cutoff, start, end, generatedAt, page } = range;
  const method = range.method;
  const dates = { gte: start, lt: end };
  const paging = { skip: (page - 1) * limit, take: limit };
  const salon = await tx.salonSettings.findFirst({
    select: { businessName: true, currency: true },
  });
  const common = {
    audit,
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    cutoff,
    generatedAt,
    page,
    method: method ?? null,
    timezone: scheduleTimezone,
    salon: salon?.businessName ?? null,
    currency: salon?.currency ?? 'LKR',
  };
  // Filter with EXISTS so split payments and multiple discounted lines never multiply bills.
  if (audit === 'voids') {
    const where: Prisma.SaleReversalWhereInput = {
      kind: 'VOID',
      createdAt: dates,
      ...(method ? { payments: { some: { payment: { method } } } } : {}),
    };
    const totals = await tx.saleReversal.aggregate({
      where,
      _count: true,
      _sum: { total: true },
    });
    const rows = await tx.saleReversal.findMany({
      where,
      ...paging,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        number: true,
        actor: operator,
        createdAt: true,
        total: true,
        reason: true,
        sale: { select: original },
      },
    });
    return {
      ...common,
      count: totals._count,
      hasNext: totals._count > page * limit,
      total: totals._sum.total?.toFixed(2) ?? '0.00',
      items: rows.map((r) => ({
        saleId: r.sale.id,
        receipt: saleNumber(r.sale.receiptNumber)!,
        postedBy: r.sale.postedBy?.email ?? 'Unknown',
        postedAt: r.sale.postedAt!,
        bill: r.sale.total!.toFixed(2),
        correction: 'CR-' + String(r.number).padStart(6, '0'),
        reversalId: r.id,
        amount: r.total.toFixed(2),
        actions: [
          {
            scope: 'Full void',
            at: r.createdAt,
            actor: r.actor.email,
            reason: r.reason,
            amount: r.total.toFixed(2),
          },
        ],
      })),
    };
  }
  const where: Prisma.SaleWhereInput = {
    status: 'POSTED',
    postedAt: dates,
    totalDiscount: { gt: 0 },
    ...(method ? { payments: { some: { method } } } : {}),
  };
  const totals = await tx.sale.aggregate({
    where,
    _count: true,
    _sum: { totalDiscount: true },
  });
  const rows = await tx.sale.findMany({
    where,
    ...paging,
    orderBy: [{ postedAt: 'desc' }, { id: 'desc' }],
    select: {
      ...original,
      totalDiscount: true,
      billDiscountAmount: true,
      billDiscountReason: true,
      billDiscountAt: true,
      billDiscountBy: operator,
      lines: {
        where: { itemDiscountAmount: { gt: 0 } },
        orderBy: { id: 'asc' },
        select: {
          nameSnapshot: true,
          itemDiscountBy: operator,
          itemDiscountAmount: true,
          itemDiscountAt: true,
          itemDiscountReason: true,
        },
      },
      reversals: {
        where: { createdAt: { lte: cutoff } },
        select: { kind: true },
      },
    },
  });
  return {
    ...common,
    count: totals._count,
    hasNext: totals._count > page * limit,
    total: totals._sum.totalDiscount?.toFixed(2) ?? '0.00',
    items: rows.map((s) => ({
      saleId: s.id,
      receipt: saleNumber(s.receiptNumber)!,
      postedBy: s.postedBy?.email ?? 'Unknown',
      postedAt: s.postedAt!,
      bill: s.total!.toFixed(2),
      amount: s.totalDiscount.toFixed(2),
      reversalId: null,
      correction: s.reversals.some((r) => r.kind === 'VOID')
        ? 'Voided'
        : s.reversals.length
          ? 'Refund recorded'
          : null,
      actions: [
        ...s.lines.map((l) => ({
          scope: 'Item · ' + l.nameSnapshot,
          actor: l.itemDiscountBy?.email ?? 'Unknown',
          at: l.itemDiscountAt,
          amount: l.itemDiscountAmount.toFixed(2),
          reason: l.itemDiscountReason,
        })),
        ...(s.billDiscountAmount.gt(0)
          ? [
              {
                scope: 'Whole bill',
                actor: s.billDiscountBy?.email ?? 'Unknown',
                at: s.billDiscountAt,
                amount: s.billDiscountAmount.toFixed(2),
                reason: s.billDiscountReason,
              },
            ]
          : []),
      ],
    })),
  };
}
export type BillAudit = Awaited<ReturnType<typeof billAudit>>;
