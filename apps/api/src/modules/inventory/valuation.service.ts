import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma, type StockBalance } from '../../generated/prisma/client';
import { developmentValuation, enableCostSnapshots } from './cost-policy';
import type {
  parseTransfer,
  parseStockChange,
  parseLowStockList,
} from './inventory.dto';

type Tx = Prisma.TransactionClient;
const StockDecimal = Prisma.Decimal.clone({ precision: 50 });
const zero = new Prisma.Decimal(0);
const productFields = {
  id: true,
  sku: true,
  name: true,
  active: true,
  unit: true,
  updatedAt: true,
} as const;
async function location(tx: Tx) {
  const row = await tx.stockLocation.findFirst({
    where: { code: 'RETAIL', archivedAt: null, kind: 'RETAIL' },
    select: { id: true, name: true },
  });
  if (!row)
    throw new ServiceUnavailableException('Retail location unavailable');
  return row;
}
function snapshot(
  product: Prisma.ProductGetPayload<{ select: typeof productFields }>,
  balance?: StockBalance | null,
) {
  const { updatedAt, ...fields } = product;
  const quantity = balance?.quantity ?? zero;
  const value = balance ? balance.value : zero;
  return {
    ...fields,
    revision:
      (balance?.revision ?? 0n).toString() + '@' + updatedAt.toISOString(),
    quantity: quantity.toFixed(3),
    value: value?.toFixed(6) ?? null,
    average:
      value !== null && quantity.gt(0)
        ? new StockDecimal(value).div(quantity).toFixed(6)
        : null,
  };
}
function options(unit: string) {
  const base = unit.toLowerCase();
  const choices: { unit: string; factor: string | null }[] = [
    { unit, factor: '1' },
  ];
  if (['bottle', 'tube', 'jar', 'pack', 'box', 'container'].includes(base))
    choices.push({ unit: 'ml', factor: null }, { unit: 'g', factor: null });
  if (['l', 'liter', 'litre', 'kg'].includes(base))
    choices.push({ unit: base === 'kg' ? 'g' : 'ml', factor: '1000' });
  return choices;
}
function backBar(
  balance: StockBalance | undefined,
  conversion?: { internalUnit: string; factor: Prisma.Decimal },
) {
  return {
    unit: conversion?.internalUnit ?? null,
    factor: conversion?.factor.toString() ?? null,
    quantity: (balance?.quantity ?? zero).toFixed(3),
    value: balance ? (balance.value?.toFixed(6) ?? null) : '0.000000',
  };
}
function requireDevelopment() {
  if (!developmentValuation())
    throw new ForbiddenException('Valuation pending production review');
}
@Injectable()
export class ValuationService {
  constructor(private readonly prisma: PrismaService) {}
  async list({ search, page }: ReturnType<typeof parseLowStockList>) {
    if (!developmentValuation()) return { enabled: false };
    return this.prisma.client.$transaction(
      async (tx) => {
        const site = await location(tx);
        const filter = { contains: search, mode: 'insensitive' as const };
        const items = await tx.product.findMany({
          where: search
            ? { OR: [{ sku: filter }, { name: filter }, { barcode: filter }] }
            : {},
          select: {
            ...productFields,
            balances: {
              where: {
                OR: [
                  { locationId: site.id },
                  { location: { code: 'BACK_BAR' } },
                ],
              },
            },
            stockTransfers: {
              take: 1,
              select: { internalUnit: true, factor: true },
            },
          },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * 20,
          take: 21,
        });
        const totals = await tx.stockBalance.aggregate({
          where: { locationId: site.id },
          _sum: { value: true },
        });
        const internalTotal = await tx.stockBalance.aggregate({
          where: { location: { code: 'BACK_BAR' } },
          _sum: { value: true },
        });
        const unknown = await tx.stockBalance.count({
          where: { locationId: site.id, value: null },
        });
        return {
          enabled: true,
          location: site.name,
          page,
          hasNext: items.length > 20,
          unknown,
          internalValue: (internalTotal._sum.value ?? zero).toFixed(6),
          knownValue: (totals._sum.value ?? zero).toFixed(6),
          items: items
            .slice(0, 20)
            .map(({ balances, stockTransfers, ...p }) => ({
              ...snapshot(
                p,
                balances.find((b) => b.locationId === site.id),
              ),
              internal: backBar(
                balances.find((b) => b.locationId !== site.id),
                stockTransfers[0],
              ),
            })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async detail(id: string) {
    requireDevelopment();
    return this.prisma.client.$transaction(
      async (tx) => {
        const site = await location(tx);
        const product = await tx.product.findUnique({
          where: { id },
          select: productFields,
        });
        if (!product) throw new NotFoundException('Unknown product');
        const where = { productId: id, locationId: site.id };
        const balance = await tx.stockBalance.findUnique({
          where: { productId_locationId: where },
        });
        const internal = await tx.stockBalance.findFirst({
          where: { productId: id, location: { code: 'BACK_BAR' } },
        });
        const transfers = await tx.stockTransfer.findMany({
          where: { productId: id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 20,
          select: {
            id: true,
            direction: true,
            quantity: true,
            internalUnit: true,
            factor: true,
            reason: true,
            createdAt: true,
            actor: { select: { email: true } },
          },
        });
        const changes = await tx.stockChange.findMany({
          where: { productId: id },
          take: 20,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            kind: true,
            unit: true,
            location: { select: { name: true } },
            createdAt: true,
            actor: { select: { email: true } },
            reason: true,
            expected: true,
            counted: true,
            unitCost: true,
            openingValue: true,
            evidence: true,
          },
        });
        const movements = await tx.stockMovement.findMany({
          where,
          take: 20,
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            kind: true,
            quantityDelta: true,
            occurredAt: true,
            cost: { select: { method: true, delta: true, balanceAfter: true } },
            change: { select: { kind: true } },
            saleLine: { select: { saleId: true } },
            returned: {
              select: { reversalId: true, line: { select: { saleId: true } } },
            },
            line: { select: { receiptId: true } },
          },
        });
        return {
          ...snapshot(product, balance),
          internal: {
            ...backBar(internal ?? undefined, transfers[0]),
            revision: 'back:' + snapshot(product, internal).revision,
          },
          options: options(product.unit),
          transfers: transfers.map((t) => ({
            ...t,
            converted: new StockDecimal(t.quantity).times(t.factor).toFixed(3),
          })),
          location: site.name,
          changes: changes.map((change) => ({
            ...change,
            variance: new StockDecimal(change.counted)
              .minus(change.expected)
              .toFixed(3),
          })),
          movements,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async transfer(input: ReturnType<typeof parseTransfer>, actorId: string) {
    requireDevelopment();
    const { id, productId, direction, reason, internalUnit } = input;
    const digest = createHash('sha256')
      .update(JSON.stringify([input, actorId]))
      .digest('hex');
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM products WHERE id=${productId}::uuid FOR UPDATE`;
        const prior = await tx.stockTransfer.findUnique({ where: { id } });
        if (prior) {
          if (prior.digest !== digest)
            throw new ConflictException('Request already used');
          return { id, productId };
        }
        const product = await tx.product.findUnique({
          where: { id: productId },
          select: productFields,
        });
        if (!product) throw new NotFoundException();
        const retail = await location(tx);
        const internal = await tx.stockLocation.findFirst({
          where: { code: 'BACK_BAR', kind: 'INTERNAL', archivedAt: null },
        });
        if (!internal)
          throw new ServiceUnavailableException('Back bar unavailable');
        const balances = await tx.stockBalance.findMany({
          where: { productId },
        });
        const front = balances.find((b) => b.locationId === retail.id),
          back = balances.find((b) => b.locationId === internal.id);
        if (
          !product.active ||
          snapshot(product, front).revision !== input.revision ||
          front?.value === null ||
          back?.value === null
        )
          throw new ConflictException('Review stock and value');
        const factor = new StockDecimal(input.factor),
          quantity = new StockDecimal(input.quantity);
        const converted = quantity.times(factor);
        const choice = options(product.unit).find(
          (o) => o.unit === internalUnit,
        );
        if (
          !choice ||
          (choice.factor && !factor.eq(choice.factor)) ||
          converted.decimalPlaces() > 3 ||
          converted.gt('99999999999.999')
        )
          throw new BadRequestException('Check conversion and precision');
        const existing = await tx.stockTransfer.findFirst({
          where: { productId },
        });
        if (
          existing &&
          (existing.internalUnit !== internalUnit ||
            !factor.eq(existing.factor))
        )
          throw new ConflictException('Conversion already set');
        if (
          direction === 'TO_INTERNAL'
            ? quantity.gt(front?.quantity ?? 0)
            : converted.gt(back?.quantity ?? 0)
        )
          throw new ConflictException('Insufficient source stock');
        const now = new Date();
        const outward = direction === 'TO_INTERNAL';
        const lots = await tx.$queryRaw<{ quantity: Prisma.Decimal }[]>`
          SELECT quantity FROM lot_balances
          WHERE product_id = ${productId}::uuid
            AND location_id = ${outward ? retail.id : internal.id}::uuid
            AND (expires_on IS NULL OR expires_on >= (${now}::timestamptz AT TIME ZONE 'Asia/Colombo')::date)
          ORDER BY expires_on NULLS LAST, created_at, lot_id
        `;
        let remaining = outward ? quantity : converted;
        for (const lot of lots) {
          const part = StockDecimal.min(remaining, lot.quantity);
          if (
            (outward ? part.times(factor) : part.div(factor)).decimalPlaces() >
            3
          )
            throw new BadRequestException('Inexact batch conversion');
          remaining = remaining.minus(part);
          if (remaining.isZero()) break;
        }
        if (!remaining.isZero())
          throw new ConflictException('Insufficient unexpired stock');
        await enableCostSnapshots(tx);
        await tx.stockTransfer.create({
          data: {
            id,
            actorId,
            productId,
            retailUnit: product.unit,
            internalUnit,
            quantity: input.quantity,
            factor: input.factor,
            direction,
            reason,
            digest,
            createdAt: now,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId: actorId,
            targetType: 'StockTransfer',
            targetId: id,
            action: 'stock.transfer',
            reason,
            changes: {
              productId,
              direction,
              retailUnit: product.unit,
              internalUnit,
              factor: input.factor,
              quantity: input.quantity,
              converted: converted.toFixed(3),
            },
          },
        });
        return { id, productId };
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException('Request already used');
      throw new ServiceUnavailableException(
        'Check transfer history before retrying',
      );
    }
  }
  async post(
    input: ReturnType<typeof parseStockChange>,
    actorId: string,
    internal = false,
  ) {
    requireDevelopment();
    const {
      productId,
      kind,
      requestId: id,
      reason,
      unitCost,
      totalValue: openingValue,
      evidence,
    } = input;
    const digest = createHash('sha256')
      .update(
        JSON.stringify(
          internal ? [input, actorId, 'BACK_BAR'] : [input, actorId],
        ),
      )
      .digest('hex');
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM products WHERE id=${productId}::uuid FOR UPDATE`;
        const existing = await tx.stockChange.findUnique({ where: { id } });
        if (existing) {
          if (existing.digest !== digest)
            throw new ConflictException('Request already used');
          return { id, productId };
        }
        const product = await tx.product.findUnique({
          where: { id: productId },
          select: productFields,
        });
        if (!product) throw new NotFoundException('Product not found');
        if (!product.active) throw new ConflictException('Archived product');
        const site = internal
          ? await tx.stockLocation.findFirst({
              where: { code: 'BACK_BAR', kind: 'INTERNAL', archivedAt: null },
            })
          : await location(tx);
        const conversion = internal
          ? await tx.stockTransfer.findFirst({ where: { productId } })
          : null;
        if (
          !site ||
          (internal &&
            (!conversion || !['COUNT', 'SPOILAGE', 'DAMAGE'].includes(kind)))
        )
          throw new ConflictException('Transfer stock before counting');
        const locationId = site.id;
        const balance = await tx.stockBalance.findUnique({
          where: { productId_locationId: { productId, locationId } },
        });
        if (
          (internal ? 'back:' : '') + snapshot(product, balance).revision !==
          input.revision
        )
          throw new ConflictException('Stock changed. Count again.');
        const expected = balance?.quantity ?? zero;
        const quantity = new StockDecimal(input.quantity ?? 0);
        const counted =
          kind === 'COUNT'
            ? quantity
            : kind === 'OPENING'
              ? expected
              : quantity.mul(kind === 'GAIN' ? 1 : -1).plus(expected);
        if (counted.lt(0)) throw new ConflictException('Insufficient stock');
        if (counted.gt(expected) !== (unitCost !== undefined))
          throw new BadRequestException('Supply unit cost only for gains');
        if (kind === 'OPENING' && (!expected.gt(0) || balance?.value !== null))
          throw new ConflictException('Opening requires unvalued stock');
        await enableCostSnapshots(tx);
        await tx.stockChange.create({
          data: {
            id,
            digest,
            actorId,
            productId,
            locationId,
            unit: conversion?.internalUnit ?? product.unit,
            kind,
            revision: balance?.revision ?? 0n,
            expected,
            counted,
            unitCost,
            openingValue,
            evidence,
            reason,
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId: actorId,
            targetType: 'StockChange',
            targetId: id,
            action: 'stock.' + kind.toLowerCase(),
            reason,
            changes: {
              productId,
              locationId,
              expected: expected.toFixed(3),
              counted: counted.toFixed(3),
              variance: new StockDecimal(counted).minus(expected).toFixed(3),
              revision: input.revision,
              unitCost: unitCost ?? null,
              openingValue: openingValue ?? null,
            },
          },
        });
        return { id, productId };
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException('Stock changed or request already used');
      throw new ServiceUnavailableException(
        'Could not confirm stock change. Check history.',
      );
    }
  }
}
