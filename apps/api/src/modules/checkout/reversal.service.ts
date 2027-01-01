import { enableCostSnapshots } from '../inventory/cost-policy';
import { createHash } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { payment, positiveMoney } from './checkout.dto';
import { eligibility, portion } from './reversal-amounts';
import {
  type abandonment,
  type preview,
  type reversal,
  invalid,
} from './reversal.dto';
import { saleNumber } from './sale-amounts';

type Tx = Prisma.TransactionClient;
type Selection = ReturnType<typeof preview>;
const zero = new Prisma.Decimal(0);
function sum(values: Prisma.Decimal[]) {
  return values.reduce((a, b) => a.plus(b), zero);
}
function hash(input: unknown) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}
function conflict(message: string): never {
  throw new ConflictException(message);
}
function correctionNumber(n: bigint) {
  return 'CR-' + String(n).padStart(6, '0');
}
const include = {
  lines: { orderBy: { id: 'asc' }, include: { returns: true } },
  payments: { orderBy: { id: 'asc' }, include: { returns: true } },
  taxPolicy: { select: { mode: true, rate: true } },
  reversals: {
    orderBy: { number: 'desc' },
    select: {
      id: true,
      kind: true,
      total: true,
      createdAt: true,
      number: true,
      reason: true,
      actor: { select: { email: true } },
    },
  },
} satisfies Prisma.SaleInclude;

async function state(tx: Tx, id: string, now: Date) {
  const sale = await tx.sale.findUnique({
    where: { id, status: 'POSTED' },
    include,
  });
  if (!sale) throw new NotFoundException('Posted sale not found');
  const { days } = await tx.refundSettings.findUniqueOrThrow({
    where: { id: 1 },
  });
  const { sameDay, inWindow } = eligibility(sale.postedAt!, now, days);
  const history = sale.reversals.map(({ number: n, total, ...r }) => ({
    ...r,
    number: correctionNumber(n),
    total: total.toFixed(2),
  }));
  const lines = sale.lines.map((l) => {
    const returned = sum(l.returns.map((x) => x.quantity));
    const original = l.netAmount!.plus(
      sale.taxPolicy?.mode === 'EXCLUSIVE' ? l.taxAmount : 0,
    );
    const paid = sum(l.returns.map((x) => x.amount));
    return {
      source: l,
      returned,
      original,
      paid,
      remaining: l.quantity.minus(returned),
    };
  });
  const payments = sale.payments.map((p) => ({
    paymentId: p.id,
    ...(p.method === 'ADVANCE' && p.reference === 'PACKAGE'
      ? { packageCredit: true }
      : {}),
    method: p.method,
    original: p.amount.toFixed(2),
    remaining: p.amount.minus(sum(p.returns.map((x) => x.amount))).toFixed(2),
  }));
  const canVoid = sameDay && !history.length;
  const canRefund =
    inWindow && lines.some((l) => l.source.productId && l.remaining.gt(0));
  const revision = hash([
    id,
    history.map((r) => r.id),
    days,
    canVoid,
    canRefund,
  ]);
  const view = {
    receiptNumber: saleNumber(sale.receiptNumber),
    currency: sale.currency,
    days,
    canVoid,
    canRefund,
    revision,
    history,
    payments,
    total: sale.total!.toFixed(2),
    remaining: sale
      .total!.minus(sum(sale.reversals.map((x) => x.total)))
      .toFixed(2),
    lines: lines.map(({ source: l, remaining, original, paid }) => ({
      lineId: l.id,
      name: l.nameSnapshot,
      unit: l.unitSnapshot,
      service: !!l.serviceId,
      quantity: l.quantity.toString(),
      remaining: remaining.toString(),
      original: original.toFixed(2),
      balance: original.minus(paid).toFixed(2),
    })),
  };
  return { view, lines };
}
function calculate(
  { view, lines }: Awaited<ReturnType<typeof state>>,
  input: Selection,
) {
  const full = input.kind === 'VOID';
  if (
    full
      ? !view.canVoid || input.lines.length !== lines.length
      : !view.canRefund
  )
    conflict('Correction unavailable');
  const entries = input.lines.map(({ lineId, quantity, disposition }) => {
    const saved = lines.find((l) => l.source.id === lineId);
    if (!saved) invalid();
    const { source: l, remaining, returned, paid, original } = saved;
    const qty = new Prisma.Decimal(quantity);
    if (qty.gt(remaining) || (full && !qty.eq(l.quantity)))
      conflict('Check remaining quantity');
    if (!!l.serviceId !== (disposition === 'SERVICE') || (!full && l.serviceId))
      invalid();
    const cumulative = returned.plus(qty);
    const allocate = (value: Prisma.Decimal) =>
      portion(value, cumulative, l.quantity);
    const target = allocate(original);
    const amount = target.minus(paid);
    // Use cumulative payable cents for tax so a fractional return cannot refund more tax than cash.
    const tax = portion(l.taxAmount, target, original).minus(
      sum(l.returns.map((x) => x.tax)),
    );
    const itemDiscount = allocate(l.itemDiscountAmount).minus(
      sum(l.returns.map((x) => x.itemDiscount)),
    );
    const billDiscount = allocate(l.allocatedBillDiscount).minus(
      sum(l.returns.map((x) => x.billDiscount)),
    );
    return {
      lineId,
      quantity: qty,
      disposition,
      amount,
      tax,
      itemDiscount,
      billDiscount,
    };
  });
  const total = sum(entries.map((e) => e.amount));
  return {
    revision: hash([view.revision, input.kind, input.lines]),
    total,
    entries,
  };
}
@Injectable()
export class ReversalService {
  constructor(private readonly prisma: PrismaService) {}
  private async transaction<T>(id: string, fn: (tx: Tx) => Promise<T>) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM sales WHERE id=${id}::uuid FOR UPDATE`;
          return fn(tx);
        },
        { timeout: 15000 },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        conflict('Request already used');
      throw new ServiceUnavailableException(
        'Could not confirm correction. Check history before retrying.',
      );
    }
  }
  review(id: string, selection?: Selection) {
    return this.transaction(id, async (tx) => {
      const current = await state(tx, id, new Date());
      if (!selection) return current.view;
      const result = calculate(current, selection);
      return {
        ...current.view,
        preview: { ...result, total: result.total.toFixed(2) },
      };
    });
  }
  async settings(days: number, actorId: string) {
    if (!Number.isInteger(days) || days < 0 || days > 365) invalid();
    return this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM refund_settings WHERE id=1 FOR UPDATE`;
      const old = await tx.refundSettings.findUniqueOrThrow({
        where: { id: 1 },
      });
      if (old.days !== days) {
        await tx.refundSettings.update({ where: { id: 1 }, data: { days } });
        await tx.auditEvent.create({
          data: {
            actorUserId: actorId,
            action: 'refund.window_changed',
            targetType: 'RefundSettings',
            targetId: '1',
            changes: { before: old.days, days },
          },
        });
      }
      return { days };
    });
  }
  abandon(id: string, input: ReturnType<typeof abandonment>, actorId: string) {
    return this.transaction(id, async (tx) => {
      const digest = hash([id, input, actorId]);
      const existing = await tx.draftAbandonment.findUnique({
        where: { saleId: id },
      });
      if (existing?.digest === digest) return { id };
      const draft = await tx.sale.findUnique({
        where: { id },
        include: {
          lines: { select: { id: true, appointmentServiceId: true } },
        },
      });
      if (!draft) throw new NotFoundException();
      if (
        existing ||
        draft.status !== 'DRAFT' ||
        draft.updatedAt.toISOString() !== input.revision
      )
        conflict('Draft changed or closed');
      const { appointmentId } = draft;
      if (appointmentId) {
        await tx.saleLine.updateMany({
          where: { saleId: id, appointmentServiceId: { not: null } },
          data: { appointmentServiceId: null, requestHash: digest },
        });
        await tx.sale.update({ where: { id }, data: { appointmentId: null } });
      }
      await tx.draftAbandonment.create({
        data: {
          saleId: id,
          actorId,
          appointmentId,
          requestId: input.requestId,
          digest,
          reason: input.reason,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: actorId,
          action: 'sale.draft_abandoned',
          targetType: 'Sale',
          targetId: id,
          reason: input.reason,
          changes: { appointmentId, lines: draft.lines },
        },
      });
      return { id };
    });
  }
  post(id: string, input: ReturnType<typeof reversal>, actorId: string) {
    return this.transaction(id, async (tx) => {
      const digest = hash([id, input, actorId]);
      const existing = await tx.saleReversal.findUnique({
        where: { requestId: input.requestId },
      });
      if (existing) {
        if (existing.digest !== digest) conflict('Request already used');
        return { id: existing.id, number: correctionNumber(existing.number) };
      }
      await tx.$queryRaw`SELECT id FROM refund_settings WHERE id=1 FOR SHARE`;
      if (input.payments.length)
        await tx.$executeRaw`LOCK TABLE cash_sessions IN SHARE ROW EXCLUSIVE MODE`;
      const createdAt = new Date();
      const current = await state(tx, id, createdAt);
      const { entries, total, revision } = calculate(current, input);
      if (input.revision !== revision) conflict('Review the updated balances');
      const ids = new Set<string>();
      const payments = input.payments.map(
        ({ paymentId, amount, reference }) => {
          const source = current.view.payments.find(
            (p) => p.paymentId === paymentId,
          );
          if (!source || ids.has(paymentId)) invalid();
          if (source.packageCredit && input.kind !== 'VOID')
            conflict('A product refund cannot restore a service session');
          ids.add(paymentId);
          const restore = ['ADVANCE', 'POINTS', 'VOUCHER'].includes(
            source.method,
          );
          if (restore && reference !== undefined) invalid();
          const parsed = restore
            ? { amount: positiveMoney(amount), reference: source.method }
            : payment({ method: source.method, amount, reference });
          const value = new Prisma.Decimal(parsed.amount);
          if (value.gt(source.remaining)) conflict('Refund exceeds payment');
          return { paymentId, amount: value, reference: parsed.reference };
        },
      );
      if (!sum(payments.map((p) => p.amount)).eq(total))
        conflict('Refund payments must equal the correction total');
      const result = await tx.saleReversal.create({
        data: {
          saleId: id,
          actorId,
          reason: input.reason,
          kind: input.kind,
          requestId: input.requestId,
          digest,
          createdAt,
          total,
          lines: { create: entries },
          payments: { create: payments },
        },
        include: { lines: true },
      });
      const restocks = result.lines.filter((e) => e.disposition === 'RESTOCK');
      if (restocks.length) {
        const ids = restocks.map(
          (e) =>
            current.lines.find((l) => l.source.id === e.lineId)!.source
              .productId!,
        );
        const active = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM products WHERE id IN (${Prisma.join(ids.map((x) => Prisma.sql`${x}::uuid`))}) AND active ORDER BY id FOR UPDATE`;
        if (active.length !== new Set(ids).size)
          conflict('Cannot restock an archived product');
        await enableCostSnapshots(tx);
      }
      for (const entry of result.lines) {
        if (entry.disposition !== 'RESTOCK') continue;
        const line = current.lines.find(
          (l) => l.source.id === entry.lineId,
        )!.source;
        await tx.stockMovement.create({
          data: {
            kind: 'RETURN',
            returnId: entry.id,
            productId: line.productId!,
            locationId: line.stockLocationId!,
            quantityDelta: entry.quantity,
            actorUserId: actorId,
            occurredAt: createdAt,
          },
        });
      }
      const document = {
        id: result.id,
        number: correctionNumber(result.number),
      };
      await tx.auditEvent.create({
        data: {
          actorUserId: actorId,
          targetType: 'Sale',
          targetId: id,
          action: input.kind === 'VOID' ? 'sale.voided' : 'sale.refunded',
          reason: input.reason,
          changes: {
            ...document,
            confirmed: true,
            total: total.toFixed(2),
            windowDays: current.view.days,
          },
        },
      });
      return document;
    });
  }
  async receipt(saleId: string, id: string) {
    const r = await this.prisma.client.saleReversal.findUnique({
      where: { id, saleId },
      include: {
        sale: {
          select: {
            currency: true,
            receiptNumber: true,
            taxPolicy: { select: { mode: true, rate: true } },
          },
        },
        lines: {
          include: {
            line: {
              select: {
                nameSnapshot: true,
                taxClass: true,
                unitSnapshot: true,
              },
            },
          },
        },
        payments: { include: { payment: { select: { method: true } } } },
      },
    });
    if (!r) throw new NotFoundException();
    return {
      number: correctionNumber(r.number),
      kind: r.kind,
      createdAt: r.createdAt,
      original: saleNumber(r.sale.receiptNumber),
      currency: r.sale.currency,
      total: r.total.toFixed(2),
      mode: r.sale.taxPolicy?.mode ?? 'NONE',
      rate: r.sale.taxPolicy?.rate.toString() ?? '0',
      tax: sum(r.lines.map((l) => l.tax)).toFixed(2),
      lines: r.lines.map((l) => ({
        name: l.line.nameSnapshot,
        unit: l.line.unitSnapshot,
        quantity: l.quantity.toString(),
        taxClass: l.line.taxClass,
        tax: l.tax.toFixed(2),
        itemDiscount: l.itemDiscount.toFixed(2),
        billDiscount: l.billDiscount.toFixed(2),
        amount: l.amount.toFixed(2),
      })),
      payments: r.payments.map((p) => ({
        method: p.payment.method,
        amount: p.amount.toFixed(2),
      })),
    };
  }
}
