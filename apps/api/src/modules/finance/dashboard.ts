import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { saleNumber } from '../checkout/sale-amounts';
import { salonClock, salonInstant, scheduleTimezone } from '../schedule-clock';
import { movementTotals } from './report';
import { invalid, date, pageNumber, method } from './finance.dto';

type Tx = Prisma.TransactionClient;
const day = (date: Date) => date.toISOString().slice(0, 10);
export function period(input: Record<string, unknown>) {
  if (
    Object.keys(input).some(
      (key) => !['from', 'to', 'method', 'page', 'period'].includes(key),
    )
  )
    invalid();
  const { period, ...rest } = input;
  const today = salonClock().date;
  if (
    period !== undefined &&
    (period !== 'month' || rest.from !== undefined || rest.to !== undefined)
  )
    invalid();
  const page = pageNumber(rest.page);
  const to = rest.to === undefined ? today : date(rest.to);
  const from = rest.from === undefined ? new Date(to) : date(rest.from);
  if (period === 'month') from.setUTCDate(1);
  if (from > to || to.getTime() - from.getTime() > 365 * 86400000) invalid();
  return {
    from,
    to,
    page,
    method:
      rest.method === undefined
        ? undefined
        : rest.method === 'ADVANCE' ||
            rest.method === 'VOUCHER' ||
            rest.method === 'POINTS'
          ? rest.method
          : method(rest.method),
    start: salonInstant(from, 0),
    end: salonInstant(to, 1440),
  };
}
type Period = ReturnType<typeof period>;
type Event = {
  saleId: string;
  reversalId: string | null;
  receipt: bigint;
  kind: string;
  at: Date;
  amount: Prisma.Decimal;
  matched?: Prisma.Decimal;
  tax?: Prisma.Decimal;
  taxMode?: string;
};
export async function details(
  tx: Tx,
  { start, end, method, page }: Period,
  report = false,
  limit = 20,
) {
  const salePart = report
    ? Prisma.sql`,${method ? Prisma.sql`(SELECT sum(p.amount) FROM payments p WHERE p.sale_id=s.id AND p.method::text=${method})` : Prisma.sql`s.total`} matched,coalesce(t.mode::text,'NONE') "taxMode",s.tax_amount tax`
    : Prisma.empty;
  const reversalPart = report
    ? Prisma.sql`,${method ? Prisma.sql`(SELECT -sum(rp.amount) FROM reversal_payments rp JOIN payments p ON p.id=rp.payment_id WHERE rp.reversal_id=r.id AND p.method::text=${method})` : Prisma.sql`-r.total`},coalesce(t.mode::text,'NONE'),(SELECT -sum(rl.tax) FROM reversal_lines rl WHERE rl.reversal_id=r.id)`
    : Prisma.empty;
  const policy = report
    ? Prisma.sql`LEFT JOIN tax_policies t ON t.id=s.tax_policy_id`
    : Prisma.empty;
  const salesFilter = method
    ? Prisma.sql`AND EXISTS(SELECT FROM payments p WHERE p.sale_id=s.id AND p.method::text=${method})`
    : Prisma.empty;
  const returnsFilter = method
    ? Prisma.sql`AND EXISTS(SELECT FROM reversal_payments rp JOIN payments p ON p.id=rp.payment_id WHERE rp.reversal_id=r.id AND p.method::text=${method})`
    : Prisma.empty;
  const rows = await tx.$queryRaw<Event[]>`
 SELECT s.id "saleId",NULL::uuid "reversalId",s.receipt_number receipt,'SALE' kind,s.posted_at at,s.total amount ${salePart}
 FROM sales s ${policy} WHERE s.posted_at>=${start} AND s.posted_at<${end} ${salesFilter}
 UNION ALL
 SELECT r.sale_id,r.id,s.receipt_number,r.kind,r.created_at,-r.total ${reversalPart}
 FROM sale_reversals r JOIN sales s ON s.id=r.sale_id ${policy} WHERE r.created_at>=${start} AND r.created_at<${end} ${returnsFilter}
 ORDER BY at DESC,${report ? Prisma.sql`kind,` : Prisma.empty}"saleId","reversalId" LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}`;
  return {
    page,
    hasNext: rows.length > limit,
    items: rows.slice(0, limit).map((row) => ({
      ...row,
      ...(report
        ? { matched: row.matched?.toFixed(2), tax: row.tax?.toFixed(2) }
        : {}),
      receipt: saleNumber(row.receipt),
      amount: row.amount.toFixed(2),
    })),
  };
}
async function leaders(tx: Tx, { start, end }: Period) {
  // Attribute service lines independently of tender splits and commission eligibility.
  const rows = await tx.$queryRaw<
    { name: string; code: string; revenue: Prisma.Decimal }[]
  >`
 WITH service AS (
 SELECT l.staff_id,l.net_amount-CASE WHEN t.mode='INCLUSIVE' THEN l.tax_amount ELSE 0 END amount
 FROM sales s JOIN sale_lines l ON l.sale_id=s.id LEFT JOIN tax_policies t ON t.id=s.tax_policy_id
 WHERE s.posted_at>=${start} AND s.posted_at<${end} AND l.service_id IS NOT NULL
 UNION ALL
 SELECT l.staff_id,rl.tax-rl.amount FROM sale_reversals r JOIN reversal_lines rl ON rl.reversal_id=r.id JOIN sale_lines l ON l.id=rl.line_id
 WHERE r.created_at>=${start} AND r.created_at<${end} AND l.service_id IS NOT NULL)
 SELECT st.display_name AS name,st.employee_code AS code,sum(service.amount) revenue FROM service JOIN staff st ON st.id=service.staff_id
 GROUP BY st.id ORDER BY revenue DESC,st.employee_code,st.id LIMIT 5`;
  return rows.map((r) => ({ ...r, revenue: r.revenue.toFixed(2) }));
}
async function stockAlerts(tx: Tx) {
  const [row] = await tx.$queryRaw<{ count: number }[]>`
 WITH balances AS (SELECT m.product_id,sum(m.quantity) quantity FROM lot_balances m
 JOIN stock_locations l ON l.id=m.location_id AND l.kind='RETAIL' WHERE m.expires_on IS NULL OR m.expires_on>=${salonClock().date}::date GROUP BY m.product_id)
 SELECT count(*)::int count FROM products p LEFT JOIN balances b ON b.product_id=p.id
 WHERE p.active AND coalesce(b.quantity,0)<=p.reorder_level`;
  return row.count;
}
export async function dashboard(tx: Tx, range: Period) {
  const { from, to, start, end } = range;
  const interval = { gte: start, lt: end };
  const now = new Date();
  const sales = await salesSummary(tx, interval);
  const visits = await tx.appointment.groupBy({
    by: ['status'],
    where: { services: { some: { startsAt: interval } } },
    _count: true,
  });
  // A later service in a visit that already started is not a new booking.
  const upcomingVisits = await tx.appointment.count({
    where: {
      status: 'BOOKED',
      services: {
        some: { startsAt: interval },
        none: { startsAt: { lte: now } },
      },
    },
  });
  const commission = await tx.commissionEntry.aggregate({
    where: { occurredAt: interval },
    _sum: { amount: true },
  });
  return {
    from: day(from),
    to: day(to),
    today: day(salonClock().date),
    timezone: scheduleTimezone,
    sales,
    commission: commission._sum.amount?.toFixed(2) ?? '0.00',
    totalVisits: visits.reduce((sum, row) => sum + row._count, 0),
    upcomingVisits,
    visits: Object.fromEntries(visits.map((v) => [v.status, v._count])),
    totals: await movementTotals(tx, from, to, start, end),
    leaders: await leaders(tx, range),
    lowStock: await stockAlerts(tx),
    ...(await details(tx, range)),
  };
}
export async function personal(tx: Tx, userId: string) {
  const staff = await tx.staff.findUnique({
    where: { userId, archivedAt: null },
    select: { id: true },
  });
  if (!staff) throw new ForbiddenException();
  const { from, start, end } = period({});
  const interval = { gte: start, lt: end };
  const rows = await tx.appointmentService.aggregate({
    where: {
      staffId: staff.id,
      startsAt: interval,
      appointment: { status: { not: 'CANCELLED' } },
    },
    _count: true,
  });
  const completedServices = await tx.appointmentService.count({
    where: {
      staffId: staff.id,
      startsAt: interval,
      appointment: { status: 'COMPLETED' },
    },
  });
  const appointments = await tx.appointment.count({
    where: {
      status: { not: 'CANCELLED' },
      services: { some: { staffId: staff.id, startsAt: interval } },
    },
  });
  const earnings = await tx.commissionEntry.aggregate({
    where: { staffId: staff.id, occurredAt: interval },
    _sum: { amount: true },
  });
  return {
    date: day(from),
    appointments,
    services: rows._count,
    completedServices,
    commission: earnings._sum.amount?.toFixed(2) ?? '0.00',
  };
}

export async function salesSummary(tx: Tx, interval: { gte: Date; lt: Date }) {
  const sales = await tx.sale.aggregate({
    where: { status: 'POSTED', postedAt: interval },
    _count: true,
    _sum: {
      grossSubtotal: true,
      totalDiscount: true,
      total: true,
      taxAmount: true,
    },
  });
  const returns = await tx.reversalLine.aggregate({
    where: { reversal: { createdAt: interval } },
    _sum: { amount: true, tax: true },
  });
  const zero = new Prisma.Decimal(0);
  const tax = (sales._sum.taxAmount ?? zero).minus(returns._sum.tax ?? zero);
  const net = (sales._sum.total ?? zero)
    .minus(returns._sum.amount ?? zero)
    .minus(tax);
  return {
    count: sales._count,
    gross: (sales._sum.grossSubtotal ?? zero).toFixed(2),
    discounts: (sales._sum.totalDiscount ?? zero).toFixed(2),
    tax: tax.toFixed(2),
    net: net.toFixed(2),
  };
}
