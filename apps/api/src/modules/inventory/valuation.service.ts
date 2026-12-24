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
import type { parseStockChange, parseLowStockList } from './inventory.dto';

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
            balances: { where: { locationId: site.id } },
          },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * 20,
          take: 21,
        });
        const totals = await tx.stockBalance.aggregate({
          where: { locationId: site.id },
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
          knownValue: (totals._sum.value ?? zero).toFixed(6),
          items: items
            .slice(0, 20)
            .map(({ balances, ...p }) => snapshot(p, balances[0])),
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
        const changes = await tx.stockChange.findMany({
          where,
          take: 20,
          orderBy: { revision: 'desc' },
          select: {
            id: true,
            kind: true,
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
  async post(input: ReturnType<typeof parseStockChange>, actorId: string) {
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
      .update(JSON.stringify([input, actorId]))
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
        const { id: locationId } = await location(tx);
        const balance = await tx.stockBalance.findUnique({
          where: { productId_locationId: { productId, locationId } },
        });
        if (snapshot(product, balance).revision !== input.revision)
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
            unit: product.unit,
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
