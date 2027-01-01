import { Prisma } from '../../generated/prisma/client';

export async function dailyReport(
  tx: Prisma.TransactionClient,
  date: Date,
  start: Date,
  end: Date,
) {
  const totals = await movementTotals(tx, date, date, start, end);
  const unassigned = await tx.cashMovement.findMany({
    where: { businessDate: date, sessionId: null },
    orderBy: { occurredAt: 'desc' },
    select: { kind: true, sourceId: true, amount: true, occurredAt: true },
  });
  const late = await tx.expense.findMany({
    where: { paidOn: date, postedAt: { gte: end } },
    select: {
      id: true,
      postedAt: true,
      amount: true,
      source: true,
      method: true,
    },
  });
  return { date: date.toISOString().slice(0, 10), totals, unassigned, late };
}

export async function movementTotals(
  tx: Prisma.TransactionClient,
  from: Date,
  to: Date,
  start: Date,
  end: Date,
) {
  const rows = await tx.$queryRaw<
    { method: string; kind: string; amount: Prisma.Decimal }[]
  >`
 WITH entries AS (
 SELECT * FROM (${tenderEntries(start, end)}) t WHERE t.method::text NOT IN ('ADVANCE','VOUCHER','POINTS')
 UNION ALL
 SELECT method,CASE WHEN kind='RECEIVE' THEN 'advances' ELSE 'payouts' END,amount FROM customer_advances WHERE created_at>=${start} AND created_at<${end}
 UNION ALL
 SELECT method,'expenses',amount FROM expenses WHERE posted_at IS NOT NULL AND paid_on BETWEEN ${from}::date AND ${to}::date
 UNION ALL
 SELECT e.method,'reversals',e.amount FROM expense_reversals r JOIN expenses e ON e.id=r.expense_id
 WHERE r.created_at>=${start} AND r.created_at<${end})
 SELECT method,kind,sum(amount) AS amount FROM entries GROUP BY method,kind`;
  return ['CASH', 'CARD', 'BANK_TRANSFER', 'ALL'].map((method) => {
    function sum(kind: string) {
      return rows
        .filter(
          (r) => r.kind === kind && (method === 'ALL' || r.method === method),
        )
        .reduce((n, r) => n.plus(r.amount), new Prisma.Decimal(0));
    }
    const collections = sum('collections'),
      refunds = sum('refunds'),
      voids = sum('voids'),
      advances = sum('advances'),
      payouts = sum('payouts'),
      expenses = sum('expenses'),
      reversals = sum('reversals');
    return {
      method,
      collections: collections.toFixed(2),
      refunds: refunds.toFixed(2),
      voids: voids.toFixed(2),
      advances: advances.toFixed(2),
      payouts: payouts.toFixed(2),
      expenses: expenses.toFixed(2),
      reversals: reversals.toFixed(2),
      net: collections
        .plus(advances)
        .minus(payouts)
        .minus(refunds)
        .minus(voids)
        .minus(expenses)
        .plus(reversals)
        .toFixed(2),
    };
  });
}

export function tenderEntries(start: Date, end: Date) {
  return Prisma.sql` SELECT p.method,'collections' AS kind,p.amount FROM payments p JOIN sales s ON s.id=p.sale_id
 WHERE s.posted_at>=${start} AND s.posted_at<${end}
 UNION ALL
 SELECT p.method,CASE WHEN r.kind='VOID' THEN 'voids' ELSE 'refunds' END,rp.amount
 FROM reversal_payments rp JOIN payments p ON p.id=rp.payment_id JOIN sale_reversals r ON r.id=rp.reversal_id
 WHERE r.created_at>=${start} AND r.created_at<${end}
`;
}
