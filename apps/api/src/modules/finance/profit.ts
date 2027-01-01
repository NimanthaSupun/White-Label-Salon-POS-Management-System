import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client';
import { salonClock, salonInstant, scheduleTimezone } from '../schedule-clock';
import { salesSummary } from './dashboard';
import { fields, date, invalid } from './finance.dto';

type Tx = Prisma.TransactionClient;
const D = Prisma.Decimal.clone({ precision: 50 });
const iso = (d: Date) => d.toISOString().slice(0, 10);
type Line = {
  kind: string;
  id: string;
  name: string;
  quantity: Prisma.Decimal;
  revenue: Prisma.Decimal;
  cost: Prisma.Decimal;
  commission: Prisma.Decimal;
  missing: number;
};
export type Section = { title: string; columns: string[]; rows: string[][] };
export async function profit(tx: Tx, query: Record<string, unknown>) {
  const params = fields(query, ['date', 'scope']);
  const scope = params.scope ?? 'month';
  if (scope !== 'day' && scope !== 'month') invalid();
  const today = salonClock().date;
  const selected = params.date === undefined ? today : date(params.date);
  const from = new Date(selected),
    to = new Date(selected);
  if (scope === 'month') {
    from.setUTCDate(1);
    to.setUTCMonth(to.getUTCMonth() + 1, 0);
    if (to > today) to.setTime(+today);
  }
  const start = salonInstant(from, 0),
    end = salonInstant(to, 1440);
  const month = iso(from).slice(0, 7);
  const settings = await tx.salonSettings.findFirst({
    select: { businessName: true, currency: true },
  });
  const sales = await salesSummary(tx, { gte: start, lt: end });
  // Aggregate material movements before joining a sale line to avoid multiplying revenue.
  const items = await tx.$queryRaw<Line[]>`
 WITH events AS (
 SELECT l.id,l.product_id,l.service_id,l.name_snapshot,l.quantity,
 l.net_amount-CASE WHEN t.mode='INCLUSIVE' THEN l.tax_amount ELSE 0 END revenue,
 coalesce(c.amount,0) commission,coalesce(m.cost,0) cost,
 (m.n=0 OR m.unknown>0)::int missing,s.posted_at at
 FROM sales s JOIN sale_lines l ON l.sale_id=s.id
 LEFT JOIN tax_policies t ON t.id=s.tax_policy_id LEFT JOIN commission_entries c ON c.line_id=l.id
 CROSS JOIN LATERAL (
 SELECT count(*) n,count(*) FILTER(WHERE mc.delta IS NULL) AS unknown,-sum(mc.delta) cost
 FROM stock_movements sm LEFT JOIN movement_costs mc ON mc.movement_id=sm.id
 WHERE sm.sale_line_id=l.id OR sm.consumed_line_id=l.id
 ) m
 WHERE s.status='POSTED' AND s.posted_at>=${start} AND s.posted_at<${end}
 UNION ALL
 SELECT rl.id,l.product_id,l.service_id,l.name_snapshot,-rl.quantity,rl.tax-rl.amount,
 coalesce(c.amount,0),-coalesce(mc.delta,0),(rl.disposition='RESTOCK' AND mc.delta IS NULL)::int,r.created_at
 FROM sale_reversals r JOIN reversal_lines rl ON rl.reversal_id=r.id JOIN sale_lines l ON l.id=rl.line_id
 LEFT JOIN commission_entries c ON c.reversal_line_id=rl.id
 LEFT JOIN stock_movements sm ON sm.return_id=rl.id LEFT JOIN movement_costs mc ON mc.movement_id=sm.id
 WHERE r.created_at>=${start} AND r.created_at<${end})
 SELECT CASE WHEN service_id IS NULL THEN 'Product' ELSE 'Service' END kind,coalesce(product_id,service_id) id,
 (array_agg(name_snapshot ORDER BY at DESC,id))[1] AS name,sum(quantity) quantity,sum(revenue) revenue,
 sum(cost) cost,sum(commission) commission,sum(missing)::int missing
 FROM events GROUP BY product_id,service_id ORDER BY kind,name,product_id,service_id`;
  const expenses = await tx.$queryRaw<
    { category: string; amount: Prisma.Decimal }[]
  >`
 WITH entries AS (
 SELECT category_name,amount FROM expenses WHERE posted_at IS NOT NULL AND paid_on BETWEEN ${from}::date AND ${to}::date
 UNION ALL SELECT e.category_name,-e.amount FROM expense_reversals r JOIN expenses e ON e.id=r.expense_id WHERE r.created_at>=${start} AND r.created_at<${end})
 SELECT category_name AS category,sum(amount) amount FROM entries GROUP BY category_name ORDER BY category_name`;
  const adjustments = await tx.$queryRaw<
    { kind: string; amount: Prisma.Decimal; missing: number }[]
  >`
 SELECT coalesce(c.kind,m.kind) kind,-coalesce(sum(mc.delta),0) amount,count(*) FILTER(WHERE mc.delta IS NULL)::int missing
 FROM stock_movements m LEFT JOIN stock_changes c ON c.id=m.change_id LEFT JOIN movement_costs mc ON mc.movement_id=m.id
 WHERE m.kind IN ('ADJUSTMENT','WASTE') AND m.occurred_at>=${start} AND m.occurred_at<${end}
 GROUP BY 1 ORDER BY 1`;
  const commissions = await tx.commissionEntry.aggregate({
    where: { occurredAt: { gte: start, lt: end } },
    _sum: { amount: true },
  });
  const commission = new D(commissions._sum.amount ?? 0);
  const sum = (rows: { amount: Prisma.Decimal }[]) =>
    rows.reduce((n, r) => n.plus(r.amount), new D(0));
  const itemSum = (key: 'revenue' | 'cost' | 'commission') =>
    items.reduce((n, r) => n.plus(r[key]), new D(0));
  const cost = itemSum('cost'),
    expense = sum(expenses),
    stock = sum(adjustments);
  const revenue = new D(sales.net);
  const gross = revenue.minus(cost);
  const interim = gross.minus(expense).minus(stock).minus(commission);
  const warnings: string[] = [];
  const missing =
    items.reduce((n, r) => n + r.missing, 0) +
    adjustments.reduce((n, r) => n + r.missing, 0);
  if (missing)
    warnings.push(
      missing +
        ' lines lack cost evidence, including services without recorded material use. Margins with missing costs are withheld.',
    );
  if (!itemSum('revenue').eq(revenue) || !itemSum('commission').eq(commission))
    warnings.push(
      'Line totals differ from sales or commission ledgers. Reconcile before use.',
    );
  const incomplete = warnings.length > 0;
  let payroll = new D(0),
    embedded = new D(0);
  let approvedRuns = 0;
  if (scope === 'month') {
    const runs = await tx.payrollDraft.findMany({
      where: {
        period: month,
        AND: [
          { events: { some: { kind: 'APPROVED' } } },
          { events: { none: { kind: 'REVERSED' } } },
        ],
      },
      select: { staffId: true, snapshot: true },
    });
    approvedRuns = runs.length;
    const outstanding = await tx.staff.count({
      where: {
        id: { notIn: runs.map((r) => r.staffId) },
        AND: [
          {
            OR: [
              { hiredOn: { lte: to } },
              { hiredOn: null, createdAt: { lt: end } },
            ],
          },
          { OR: [{ archivedAt: null }, { archivedAt: { gte: start } }] },
        ],
      },
    });
    if (outstanding)
      warnings.push(
        outstanding +
          ' staff profiles have no approved payroll for this month.',
      );
    if (month === iso(today).slice(0, 7))
      warnings.push('Month in progress. Monthly payroll is incomplete.');
    for (const run of runs) {
      const lines = Object.fromEntries(
        (run.snapshot as { lines: string[][] }).lines,
      ) as Record<string, string>;
      payroll = payroll.plus(lines['Employer cost']);
      embedded = embedded.plus(lines.Commission);
    }
    if (!embedded.eq(commission))
      warnings.push(
        'Approved payroll commission differs from the commission ledger. Review unapproved or changed earnings.',
      );
  }
  const labour = payroll.minus(embedded);
  const sections: Section[] = [
    {
      title: 'Operating result',
      columns: ['Measure', 'LKR'],
      rows: [
        ['Revenue excluding tax', sales.net],
        ['Known direct costs', cost.toFixed(6)],
        ['Gross profit', missing ? 'Incomplete' : gross.toFixed(6)],
        ['Operating expenses', expense.toFixed(2)],
        ['Net stock losses', stock.toFixed(6)],
        ['Commission ledger', commission.toFixed(2)],
        [
          'Before salary and employer charges',
          incomplete ? 'Incomplete' : interim.toFixed(6),
        ],
        ...(scope === 'month'
          ? [
              [
                'Approved employer cost (' + approvedRuns + ')',
                payroll.toFixed(2),
              ],
              ['Commission included in payroll', embedded.toFixed(2)],
              ['Additional payroll cost', labour.toFixed(2)],
              [
                'Operating profit',
                warnings.length
                  ? 'Incomplete'
                  : interim.minus(labour).toFixed(6),
              ],
            ]
          : []),
      ],
    },
    {
      title: 'Item contribution',
      columns: [
        'Type',
        'Item',
        'Net units',
        'Revenue',
        'Known cost',
        'Commission',
        'Contribution',
      ],
      rows: items.map((i) => [
        i.kind,
        i.name,
        i.quantity.toFixed(3),
        i.revenue.toFixed(2),
        i.cost.toFixed(6),
        i.commission.toFixed(2),
        i.missing
          ? 'Incomplete'
          : new D(i.revenue).minus(i.cost).minus(i.commission).toFixed(6),
      ]),
    },
    {
      title: 'Posted expenses',
      columns: ['Category', 'Net LKR'],
      rows: expenses.map((e) => [e.category, e.amount.toFixed(2)]),
    },
    {
      title: 'Inventory adjustments',
      columns: ['Reason', 'Known loss LKR', 'Unvalued'],
      rows: adjustments.map((a) => [
        a.kind,
        a.amount.toFixed(6),
        String(a.missing),
      ]),
    },
  ];
  const notes = [
    'Revenue includes posted bills after discounts, less refunds and voids on their correction dates. Tax is excluded.',
    'Contribution deducts recorded product or material costs and commission before shared expenses. Restocks restore cost. Consumed materials remain charged.',
    'Expenses use paid dates and reversal dates. Stock gains reduce losses. Purchases, supplier payments and debt settlements are excluded.',
    scope === 'day'
      ? 'Daily figures exclude monthly salary and employer charges.'
      : 'Approved payroll includes employer charges. Embedded commission is removed before applying the commission ledger once.',
  ];
  const data = {
    salon: settings?.businessName ?? 'Salon',
    currency: settings?.currency ?? 'LKR',
    timezone: scheduleTimezone,
    scope,
    from: iso(from),
    to: iso(to),
    sections,
    warnings,
    notes,
  };
  return {
    ...data,
    version: createHash('sha256').update(JSON.stringify(data)).digest('hex'),
    generatedAt: new Date().toISOString(),
  };
}
export type Profit = Awaited<ReturnType<typeof profit>>;
