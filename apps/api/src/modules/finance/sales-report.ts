import { Prisma } from '../../generated/prisma/client';
import { scheduleTimezone } from '../schedule-clock';
import { details, period, salesSummary } from './dashboard';
import { invalid } from './finance.dto';
import { tenderEntries } from './report';

export function reportRange({ cutoff, ...filters }: Record<string, unknown>) {
  const range = period(filters);
  const generatedAt = new Date();
  const asOf =
    cutoff === undefined
      ? generatedAt
      : new Date(typeof cutoff === 'string' ? cutoff : NaN);
  if (
    !Number.isFinite(+asOf) ||
    asOf > generatedAt ||
    (cutoff !== undefined && asOf.toISOString() !== cutoff)
  )
    invalid('Invalid cutoff');
  // Timestamps are stored at millisecond precision. Include the cutoff itself.
  return {
    ...range,
    generatedAt,
    cutoff: asOf,
    end: new Date(Math.min(+range.end, +asOf + 1)),
  };
}
export async function salesReport(
  tx: Prisma.TransactionClient,
  range: ReturnType<typeof reportRange>,
  limit = 20,
) {
  const { start, end, from, to, generatedAt, cutoff, method } = range;
  const salon = await tx.salonSettings.findFirst({
    select: { businessName: true, currency: true },
  });
  const sales = await salesSummary(tx, { gte: start, lt: end });
  const rows = await tx.$queryRaw<
    { method: string; kind: string; amount: Prisma.Decimal }[]
  >`
WITH entries AS (${tenderEntries(start, end)})
SELECT method,kind,sum(amount) amount FROM entries GROUP BY method,kind`;
  const tenders = [
    'CASH',
    'CARD',
    'BANK_TRANSFER',
    ...['ADVANCE', 'VOUCHER', 'POINTS'].filter((key) =>
      rows.some((r) => r.method === key),
    ),
    'ALL',
  ].map((key) => {
    const sum = (kind: string) =>
      rows
        .filter((r) => r.kind === kind && (key === 'ALL' || r.method === key))
        .reduce((n, r) => n.plus(r.amount), new Prisma.Decimal(0));
    const collections = sum('collections'),
      refunds = sum('refunds'),
      voids = sum('voids');
    return {
      method: key,
      collections: collections.toFixed(2),
      refunds: refunds.toFixed(2),
      voids: voids.toFixed(2),
      net: collections.minus(refunds).minus(voids).toFixed(2),
    };
  });
  const expected = new Prisma.Decimal(sales.net).plus(sales.tax);
  const difference = new Prisma.Decimal(tenders[tenders.length - 1].net).minus(
    expected,
  );
  return {
    salon: salon?.businessName ?? null,
    currency: salon?.currency ?? 'LKR',
    timezone: scheduleTimezone,
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    generatedAt,
    cutoff,
    method: method ?? null,
    sales,
    tenders,
    expected: expected.toFixed(2),
    difference: difference.toFixed(2),
    selectedNet: tenders.find((t) => t.method === (method ?? 'ALL'))!.net,
    ...(await details(tx, range, true, limit)),
  };
}
