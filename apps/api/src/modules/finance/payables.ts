import {
  developmentValuation,
  enableCostSnapshots,
} from '../inventory/cost-policy';
import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { parseSalonDate, salonClock } from '../schedule-clock';
import { receiptNumber } from '../inventory/goods-receipts.service';
import { fields, invalid, money, date, id, method } from './finance.dto';

type Tx = Prisma.TransactionClient;
const iso = (value: Date) => value.toISOString().slice(0, 10);
function command(input: unknown, keys: string[]) {
  const data = fields(input, [
    'requestId',
    'reference',
    'amount',
    'confirmed',
    ...keys,
  ]);
  if (data.confirmed !== true || typeof data.reference !== 'string') invalid();
  const reference = data.reference.trim().toUpperCase();
  if (
    !/^[A-Z0-9][A-Z0-9._/-]{0,79}$/.test(reference) ||
    /\d{13}/.test(reference.replace(/[._/-]/g, ''))
  )
    invalid('Check the external reference');
  return {
    data,
    base: {
      requestId: id(data.requestId),
      reference,
      amount: money(data.amount),
    },
  };
}
export function approval(input: unknown) {
  const { data, base } = command(input, ['receiptId', 'issuedOn', 'dueOn']);
  const issuedOn = date(data.issuedOn),
    dueOn = parseSalonDate(data.dueOn);
  if (!dueOn || dueOn < issuedOn) invalid('Check invoice dates');
  return { ...base, issuedOn, dueOn, receiptId: id(data.receiptId) };
}
export function allocation(input: unknown) {
  const { data, base } = command(input, [
    'kind',
    'method',
    'appliedOn',
    'returnLineId',
    'returnQuantity',
    'returnReason',
  ]);
  const kind = data.kind;
  if (kind !== 'PAYMENT' && kind !== 'CREDIT') invalid();
  if (kind === 'CREDIT' && data.method != null) invalid();
  const { returnLineId, returnQuantity, returnReason } = data;
  let details:
    | { returnLineId: string; returnQuantity: string; returnReason: string }
    | undefined;
  if (
    returnLineId !== undefined ||
    returnReason !== undefined ||
    returnQuantity !== undefined
  ) {
    if (
      !developmentValuation() ||
      kind !== 'CREDIT' ||
      typeof returnQuantity !== 'string' ||
      !/^\d{1,11}(\.\d{1,3})?$/.test(returnQuantity) ||
      !/[1-9]/.test(returnQuantity) ||
      typeof returnReason !== 'string' ||
      returnReason.trim().length < 3 ||
      returnReason.length > 250 ||
      /\p{Cc}/u.test(returnReason)
    )
      invalid();
    details = {
      returnLineId: id(returnLineId),
      returnQuantity,
      returnReason: returnReason.trim(),
    };
  }
  return {
    ...base,
    ...details,
    kind,
    method: kind === 'PAYMENT' ? method(data.method) : null,
    appliedOn: date(data.appliedOn),
  };
}
export function correction(input: unknown) {
  const data = fields(input, [
    'kind',
    'paymentId',
    'requestId',
    'confirmed',
    'reason',
    'amount',
    'method',
    'reference',
    'appliedOn',
  ]);
  if (
    data.confirmed !== true ||
    typeof data.reason !== 'string' ||
    data.reason.trim().length < 3 ||
    data.reason.length > 250 ||
    /\p{Cc}/u.test(data.reason)
  )
    invalid();
  const { paymentId, reason, kind, ...rest } = data;
  if (kind !== 'REPLACE' && kind !== 'REVERSE') invalid();
  if (kind === 'REVERSE') fields(rest, ['requestId', 'confirmed']);
  return {
    requestId: id(data.requestId),
    paymentId: id(paymentId),
    reason: reason.trim(),
    replacement:
      kind === 'REPLACE' ? allocation({ ...rest, kind: 'PAYMENT' }) : null,
  };
}
export async function correct(
  tx: Tx,
  supplierId: string,
  invoiceId: string,
  actorId: string,
  input: ReturnType<typeof correction>,
) {
  const original = await tx.supplierSettlement.findFirst({
    where: { id: input.paymentId, invoiceId, supplierId, kind: 'PAYMENT' },
    include: { correction: true },
  });
  if (!original) throw new NotFoundException();
  if (original.groupId) invalid('Reverse the entire split payment');
  if (original.correction)
    throw new ConflictException({
      code: 'corrected',
      message: 'Payment already corrected',
    });
  const r = input.replacement;
  if (
    r &&
    original.amount.eq(r.amount) &&
    original.reference === r.reference &&
    original.method === r.method &&
    +original.appliedOn === +r.appliedOn
  )
    invalid('Nothing changed');
  await tx.supplierPaymentCorrection.create({
    data: {
      id: input.requestId,
      paymentId: original.id,
      actorId,
      reason: input.reason,
      replaced: !!r,
    },
  });
  if (r) await allocate(tx, supplierId, invoiceId, actorId, r);
  return invoiceId;
}
export async function approve(
  tx: Tx,
  supplierId: string,
  actorId: string,
  input: ReturnType<typeof approval>,
) {
  const { requestId, ...values } = input;
  const receipt = await tx.goodsReceipt.findFirst({
    where: { id: values.receiptId, supplierId, status: 'POSTED' },
    select: { totalCost: true },
  });
  if (!receipt?.totalCost?.eq(values.amount))
    invalid('Check posted receipt and amount');
  await tx.supplierInvoice.create({
    data: { ...values, id: requestId, supplierId, actorId },
  });
  return requestId;
}
export async function allocate(
  tx: Tx,
  supplierId: string,
  invoiceId: string,
  actorId: string,
  input: ReturnType<typeof allocation>,
  groupId?: string,
) {
  const { requestId, ...values } = input;
  const bill = await tx.supplierInvoice.findUnique({
    where: { id: invoiceId, supplierId },
  });
  if (!bill) throw new NotFoundException();
  if (values.appliedOn < bill.issuedOn) invalid('Cannot precede the invoice');
  const applied = await tx.supplierSettlement.aggregate({
    where: { invoiceId, correction: null },
    _sum: { amount: true },
  });
  if (values.amount.plus(applied._sum.amount ?? 0).gt(bill.amount))
    throw new ConflictException({
      code: 'balance',
      message: 'Review outstanding balance',
    });
  if (values.returnLineId && values.returnQuantity) {
    const line = await tx.goodsReceiptLine.findFirst({
      where: { id: values.returnLineId, receiptId: bill.receiptId },
    });
    if (!line) invalid();
    await tx.$queryRaw`SELECT id FROM products WHERE id=${line.productId}::uuid FOR UPDATE`;
    const [check] = await tx.$queryRaw<
      { credit: Prisma.Decimal; available: Prisma.Decimal }[]
    >`
SELECT round((prev.qty+${values.returnQuantity}::numeric)*r.unit_cost,2)-round(prev.qty*r.unit_cost,2) credit,
least(b.quantity,r.quantity-prev.qty) available
FROM goods_receipt_lines r JOIN stock_movements m ON m.goods_receipt_line_id=r.id
JOIN lot_balances b ON b.origin_id=m.id AND b.location_id=m.location_id
JOIN stock_balances s ON s.product_id=m.product_id AND s.location_id=m.location_id AND s.value IS NOT NULL
CROSS JOIN LATERAL (SELECT coalesce(sum(return_quantity),0) qty FROM supplier_settlements WHERE return_line_id=r.id) prev
WHERE r.id=${line.id}::uuid`;
    if (!check || check.available.lt(values.returnQuantity))
      throw new ConflictException({
        code: 'return_stock',
        message: 'Check original retail batch',
      });
    if (!check.credit.eq(values.amount))
      invalid('Credit must match original cost');
    await enableCostSnapshots(tx);
  }
  if (
    !groupId &&
    (await tx.supplierSettlement.findFirst({
      where: {
        supplierId,
        kind: values.kind,
        reference: values.reference,
        correction: null,
      },
    }))
  )
    throw new ConflictException({
      code: 'duplicate',
      message: 'Reference already used',
    });
  await tx.supplierSettlement.create({
    data: { ...values, groupId, id: requestId, invoiceId, supplierId, actorId },
  });
  return invoiceId;
}
export async function statement(tx: Tx, supplierId: string, page: number) {
  const supplier = await tx.supplier.findUnique({
    where: { id: supplierId },
    select: { name: true },
  });
  if (!supplier) throw new NotFoundException();
  const today = salonClock().date;
  const [{ openInvoices, ...totals }] = await tx.$queryRaw<
    ({
      openInvoices: { id: string; reference: string; balance: string }[];
    } & Record<
      'invoiced' | 'paid' | 'credits' | 'outstanding' | 'overdue',
      Prisma.Decimal
    >)[]
  >`
 WITH balances AS (SELECT i.id,i.reference,i.amount,i.due_on,
 COALESCE(sum(s.amount) FILTER(WHERE s.kind='PAYMENT'),0) paid,
 COALESCE(sum(s.amount) FILTER(WHERE s.kind='CREDIT'),0) credits
 FROM supplier_invoices i LEFT JOIN supplier_settlements s ON s.invoice_id=i.id AND NOT EXISTS(SELECT FROM supplier_payment_corrections c WHERE c.payment_id=s.id)
 WHERE i.supplier_id=${supplierId}::uuid GROUP BY i.id)
 SELECT coalesce(sum(amount),0) invoiced,coalesce(sum(paid),0) paid,coalesce(sum(credits),0) credits,
 coalesce(sum(amount-paid-credits),0) outstanding,
 coalesce(sum(amount-paid-credits) FILTER(WHERE due_on<${today}::date),0) overdue,
 coalesce(jsonb_agg(jsonb_build_object('id',id,'reference',reference,'balance',(amount-paid-credits)::text)
 ORDER BY due_on,id) FILTER(WHERE amount>paid+credits),'[]'::jsonb) "openInvoices" FROM balances`;
  const paging = { skip: (page - 1) * 20, take: 21 };
  const receipts = await tx.goodsReceipt.findMany({
    ...paging,
    where: {
      supplierId,
      status: 'POSTED',
      totalCost: { gt: 0 },
      invoice: null,
    },
    orderBy: [{ receivedOn: 'desc' }, { id: 'asc' }],
    select: {
      id: true,
      receiptNumber: true,
      totalCost: true,
      receivedOn: true,
    },
  });
  const actor = { select: { email: true } };
  const invoices = await tx.supplierInvoice.findMany({
    ...paging,
    where: { supplierId },
    orderBy: [{ dueOn: 'desc' }, { id: 'asc' }],
    include: {
      actor,
      receipt: {
        select: {
          receiptNumber: true,
          lines: {
            select: {
              id: true,
              lineNumber: true,
              skuSnapshot: true,
              unitSnapshot: true,
              lotNumber: true,
              unitCost: true,
            },
          },
        },
      },
      settlements: {
        include: { group: true, actor, correction: { include: { actor } } },
        orderBy: [{ appliedOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });
  return {
    openInvoices,
    name: supplier.name,
    today: iso(today),
    page,
    hasNext: receipts.length > 20 || invoices.length > 20,
    totals: Object.fromEntries(
      Object.entries(totals).map(([key, value]) => [key, value.toFixed(2)]),
    ),
    receipts: receipts.slice(0, 20).map((r) => ({
      id: r.id,
      number: receiptNumber(r.receiptNumber),
      amount: r.totalCost!.toFixed(2),
      receivedOn: iso(r.receivedOn),
    })),
    invoices: invoices.slice(0, 20).map((i) => {
      const balance = i.settlements.reduce(
        (n, s) => (s.correction ? n : n.minus(s.amount)),
        i.amount,
      );
      return {
        id: i.id,
        returnLines: developmentValuation()
          ? i.receipt.lines.map((l) => ({
              id: l.id,
              label:
                '#' +
                l.lineNumber +
                ' ' +
                l.skuSnapshot +
                ' · ' +
                (l.lotNumber ?? 'Unknown batch') +
                ' · LKR ' +
                l.unitCost.toFixed(2) +
                ' / ' +
                l.unitSnapshot,
            }))
          : [],
        number: receiptNumber(i.receipt.receiptNumber),
        reference: i.reference,
        actor: i.actor.email,
        issuedOn: iso(i.issuedOn),
        dueOn: iso(i.dueOn),
        amount: i.amount.toFixed(2),
        balance: balance.toFixed(2),
        status: balance.isZero()
          ? 'SETTLED'
          : i.dueOn < today
            ? 'OVERDUE'
            : 'OPEN',
        settlements: i.settlements.map((s) => ({
          id: s.id,
          groupId: s.groupId,
          groupTotal: s.group?.total.toFixed(2),
          correction: s.correction
            ? {
                actor: s.correction.actor.email,
                reason: s.correction.reason,
                at: s.correction.createdAt,
                replacementId: s.correction.replaced ? s.correction.id : null,
              }
            : null,
          returnLineId: s.returnLineId,
          returnQuantity: s.returnQuantity?.toFixed(3),
          returnReason: s.returnReason,
          reference: s.reference,
          kind: s.kind,
          method: s.method,
          appliedOn: iso(s.appliedOn),
          amount: s.amount.toFixed(2),
          actor: s.actor.email,
        })),
      };
    }),
  };
}

export function splitPayment(input: unknown) {
  const { data, base } = command(input, ['method', 'appliedOn', 'allocations']);
  if (
    !Array.isArray(data.allocations) ||
    data.allocations.length < 2 ||
    data.allocations.length > 20
  )
    invalid();
  const allocations = data.allocations
    .map((v: unknown) => {
      const row = fields(v, ['invoiceId', 'amount']);
      return { invoiceId: id(row.invoiceId), amount: money(row.amount) };
    })
    .sort((a, b) => a.invoiceId.localeCompare(b.invoiceId));
  if (
    new Set(allocations.map((a) => a.invoiceId)).size !== allocations.length ||
    !allocations
      .reduce((sum, a) => sum.plus(a.amount), new Prisma.Decimal(0))
      .eq(base.amount)
  )
    invalid('Check payment allocations');
  return {
    ...base,
    method: method(data.method),
    appliedOn: date(data.appliedOn),
    allocations,
  };
}
export async function split(
  tx: Tx,
  supplierId: string,
  actorId: string,
  input: ReturnType<typeof splitPayment>,
) {
  const { requestId, reference, method, appliedOn, allocations, amount } =
    input;
  if (
    await tx.supplierSettlement.findFirst({
      where: { supplierId, kind: 'PAYMENT', reference, correction: null },
    })
  )
    throw new ConflictException({
      code: 'duplicate',
      message: 'Payment reference already used',
    });
  await tx.supplierPaymentGroup.create({
    data: { id: requestId, total: amount },
  });
  for (const part of allocations)
    await allocate(
      tx,
      supplierId,
      part.invoiceId,
      actorId,
      {
        requestId: randomUUID(),
        kind: 'PAYMENT',
        reference,
        method,
        appliedOn,
        amount: part.amount,
      },
      requestId,
    );
  return requestId;
}
export function reverseSplit(input: unknown) {
  const b = fields(input, ['requestId', 'reason', 'confirmed']);
  if (
    b.confirmed !== true ||
    typeof b.reason !== 'string' ||
    b.reason.trim().length < 3 ||
    b.reason.length > 250 ||
    /\p{Cc}/u.test(b.reason)
  )
    invalid();
  return { requestId: id(b.requestId), reason: b.reason.trim() };
}
export async function undoSplit(
  tx: Tx,
  supplierId: string,
  groupId: string,
  actorId: string,
  input: ReturnType<typeof reverseSplit>,
) {
  const rows = await tx.supplierSettlement.findMany({
    where: { supplierId, groupId },
    include: { correction: true },
  });
  if (!rows.length) throw new NotFoundException();
  if (rows.some((r) => r.correction))
    throw new ConflictException({
      code: 'corrected',
      message: 'Already reversed',
    });
  await tx.supplierPaymentCorrection.createMany({
    data: rows.map((row) => ({
      id: randomUUID(),
      paymentId: row.id,
      actorId,
      reason: input.reason,
      replaced: false,
    })),
  });
  return groupId;
}
