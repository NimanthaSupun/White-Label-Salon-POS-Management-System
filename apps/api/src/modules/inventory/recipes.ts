import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { parseSalonDate, salonClock } from '../schedule-clock';
import { developmentValuation, enableCostSnapshots } from './cost-policy';
import { inventoryId } from './inventory.dto';

type Tx = Prisma.TransactionClient;
type Line = {
  id: string;
  serviceId: string | null;
  productId: string | null;
  quantity: Prisma.Decimal;
  nameSnapshot: string;
};
type Override = {
  lineId: string;
  ingredientId: string;
  quantity: string;
  reason: string;
};
const day = (date: Date) => date.toISOString().slice(0, 10);
function issue() {
  return new ConflictException({
    code: 'checkout_materials',
    message: 'Check recipe, actual usage and eligible back-bar stock',
  });
}
function enabled() {
  if (!developmentValuation())
    throw new ForbiddenException('Back-bar valuation disabled');
}
function fields(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !keys.includes(k))
  )
    throw new BadRequestException('Invalid material fields');
  return input as Record<string, unknown>;
}
function amount(value: unknown, allowZero = false) {
  if (
    typeof value !== 'string' ||
    !/^\d{1,8}(\.\d{1,3})?$/.test(value) ||
    (!allowZero && !/[1-9]/.test(value))
  )
    throw new BadRequestException('Check material quantity');
  return new Prisma.Decimal(value).toFixed(3);
}
function reason(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.trim().length < 3 ||
    value.length > 250 ||
    /\p{Cc}/u.test(value)
  )
    throw new BadRequestException('Provide a reason');
  return value.trim();
}
export function overrides(input: unknown): Override[] | undefined {
  if (input === undefined) return;
  if (!Array.isArray(input) || input.length > 100)
    throw new BadRequestException('Invalid overrides');
  return input.map((row: unknown) => {
    const b = fields(row, ['lineId', 'ingredientId', 'quantity', 'reason']);
    return {
      lineId: inventoryId(b.lineId),
      ingredientId: inventoryId(b.ingredientId),
      quantity: amount(b.quantity),
      reason: reason(b.reason),
    };
  });
}

async function standards(tx: Tx, lines: Line[], at: Date) {
  const services = lines.flatMap((l) => (l.serviceId ? [l.serviceId] : []));
  if (!services.length) return [];
  const versions = await tx.ingredientVersion.findMany({
    where: {
      serviceId: { in: services },
      effectiveOn: { lte: salonClock(at).date },
    },
    orderBy: [{ effectiveOn: 'desc' }, { sequence: 'desc' }],
    distinct: ['serviceId', 'productId'],
    include: { product: { select: { name: true, sku: true, active: true } } },
  });
  return lines.flatMap((l) =>
    versions
      .filter((v) => v.serviceId === l.serviceId && v.quantity.gt(0))
      .map((v) => ({
        lineId: l.id,
        service: l.nameSnapshot,
        ingredientId: v.id,
        productId: v.productId,
        active: v.product.active,
        product: v.product.name,
        sku: v.product.sku,
        unit: v.unit,
        standard: v.quantity.times(l.quantity).toFixed(3),
      })),
  );
}
async function backBar(tx: Tx) {
  const site = await tx.stockLocation.findFirst({
    where: { code: 'BACK_BAR', kind: 'INTERNAL', archivedAt: null },
  });
  if (!site) throw issue();
  return site.id;
}
export async function prepareUsage(
  tx: Tx,
  lines: Line[],
  at: Date,
  actorUserId: string,
  changes: Override[] = [],
) {
  const standardsList = await standards(tx, lines, at);
  const pending = new Map(changes.map((c) => [c.lineId + c.ingredientId, c]));
  if (pending.size !== changes.length) throw issue();
  if (!standardsList.length && !changes.length) return [];
  if (!developmentValuation()) throw issue();
  const locationId = await backBar(tx);
  const products = [
    ...new Set([
      ...lines.flatMap((l) => (l.productId ? [l.productId] : [])),
      ...standardsList.map((s) => s.productId),
    ]),
  ];
  if (!products.length) throw issue();
  const locked = await tx.$queryRaw<
    { id: string; active: boolean }[]
  >`SELECT id,active FROM products WHERE id IN (${Prisma.join(products.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
  const balances = await tx.$queryRaw<{ id: string; qty: Prisma.Decimal }[]>`
 SELECT b.product_id id,sum(b.quantity) qty FROM lot_balances b
 JOIN stock_balances s USING(product_id,location_id)
 WHERE b.location_id=${locationId}::uuid AND s.value IS NOT NULL AND (b.expires_on IS NULL OR b.expires_on>=${salonClock(at).date}::date)
 GROUP BY b.product_id`;
  const available = new Map(balances.map((b) => [b.id, b.qty]));
  const rows = standardsList.map((s) => {
    const key = s.lineId + s.ingredientId;
    const override = pending.get(key);
    pending.delete(key);
    const actual = new Prisma.Decimal(override?.quantity ?? s.standard);
    const balance = available.get(s.productId);
    if (
      !balance ||
      balance.lt(actual) ||
      !locked.some((p) => p.id === s.productId && p.active)
    )
      throw issue();
    available.set(s.productId, balance.minus(actual));
    return {
      kind: 'CONSUMPTION',
      productId: s.productId,
      locationId,
      actorUserId,
      occurredAt: at,
      quantityDelta: actual.negated(),
      consumedLineId: s.lineId,
      ingredientId: s.ingredientId,
      standardQuantity: s.standard,
      usageReason: override?.reason ?? null,
    };
  });
  if (pending.size) throw issue();
  return rows;
}

export async function recipeView(tx: Tx, saleId?: string) {
  if (!developmentValuation()) return { enabled: false, usage: [] };
  if (saleId) {
    const lines = await tx.saleLine.findMany({
      where: { saleId, sale: { status: 'DRAFT' } },
    });
    return { enabled: true, usage: await standards(tx, lines, new Date()) };
  }
  const services = await tx.service.findMany({
    where: { active: true },
    select: { id: true, name: true, code: true },
    orderBy: { name: 'asc' },
  });
  const conversions = await tx.stockTransfer.findMany({
    distinct: ['productId'],
    include: { product: true },
    orderBy: { createdAt: 'desc' },
  });
  const versions = await tx.ingredientVersion.findMany({
    include: { service: true, product: true },
    orderBy: [{ effectiveOn: 'desc' }, { sequence: 'desc' }],
  });
  const entries = await tx.stockMovement.findMany({
    where: { kind: { in: ['WASTE', 'CONSUMPTION'] } },
    include: {
      ingredient: true,
      consumedLine: { include: { sale: true } },
      lotAllocations: { include: { lot: true } },
    },
    orderBy: { occurredAt: 'desc' },
    take: 50,
  });
  return {
    enabled: true,
    today: day(salonClock().date),
    services,
    products: conversions.map((t) => ({
      id: t.productId,
      name: t.product.name,
      sku: t.product.sku,
      unit: t.internalUnit,
    })),
    versions: versions.map((v) => ({
      id: v.id,
      service: v.service.name,
      product: v.product.name,
      sku: v.product.sku,
      unit: v.unit,
      effectiveOn: day(v.effectiveOn),
      quantity: v.quantity.toFixed(3),
      reason: v.reason,
    })),
    entries: entries.map((m) => {
      const p = conversions.find((t) => t.productId === m.productId);
      return {
        id: m.id,
        at: m.occurredAt,
        product: p?.product.name,
        sku: p?.product.sku,
        unit: p?.internalUnit,
        service: m.consumedLine?.nameSnapshot,
        receipt: m.consumedLine?.sale.receiptNumber?.toString(),
        standard: m.standardQuantity?.toFixed(3),
        actual: m.quantityDelta.abs().toFixed(3),
        reason: m.usageReason,
        batches: m.lotAllocations.map((a) => ({
          number: a.lot.lotNumber,
          quantity: a.quantity.abs().toFixed(3),
        })),
      };
    }),
  };
}

export async function recordMaterial(
  tx: Tx,
  input: unknown,
  actorId: string,
  waste: boolean,
) {
  enabled();
  const b = fields(input, [
    'requestId',
    'productId',
    'quantity',
    'reason',
    'confirmed',
    ...(waste ? [] : ['serviceId', 'effectiveOn']),
  ]);
  if (b.confirmed !== true)
    throw new BadRequestException('Confirmation required');
  const id = inventoryId(b.requestId),
    productId = inventoryId(b.productId),
    quantity = amount(b.quantity, !waste),
    note = reason(b.reason);
  const serviceId = waste ? null : inventoryId(b.serviceId);
  if (serviceId)
    await tx.$queryRaw`SELECT id FROM services WHERE id=${serviceId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM products WHERE id=${productId}::uuid FOR UPDATE`;
  const conversion = await tx.stockTransfer.findFirst({
    where: { productId },
    include: { product: true },
  });
  if (!conversion) throw issue();
  const unit = conversion.internalUnit;
  const now = new Date();
  if (serviceId) {
    const effectiveOn = parseSalonDate(b.effectiveOn);
    if (!effectiveOn) throw new BadRequestException('Invalid start date');
    const prior = await tx.ingredientVersion.findUnique({ where: { id } });
    if (prior) {
      if (
        prior.serviceId !== serviceId ||
        prior.productId !== productId ||
        prior.actorId !== actorId ||
        prior.reason !== note ||
        !prior.quantity.eq(quantity) ||
        +prior.effectiveOn !== +effectiveOn
      )
        throw issue();
      return { id };
    }
    if (effectiveOn < salonClock(now).date)
      throw new BadRequestException('Cannot backdate a recipe');
    if (
      (!conversion.product.active && Number(quantity) > 0) ||
      !(await tx.service.findFirst({ where: { id: serviceId, active: true } }))
    )
      throw issue();
    await tx.ingredientVersion.create({
      data: {
        id,
        productId,
        serviceId,
        actorId,
        quantity,
        unit,
        effectiveOn,
        reason: note,
      },
    });
  } else {
    const prior = await tx.stockMovement.findUnique({ where: { id } });
    if (prior) {
      if (
        prior.kind !== 'WASTE' ||
        prior.productId !== productId ||
        prior.actorUserId !== actorId ||
        prior.usageReason !== note ||
        !prior.quantityDelta.negated().eq(quantity)
      )
        throw issue();
      return { id };
    }
    const locationId = await backBar(tx);
    const balance = await tx.stockBalance.findFirst({
      where: { productId, locationId },
    });
    if (!balance || balance.value === null || balance.quantity.lt(quantity))
      throw issue();
    await enableCostSnapshots(tx);
    await tx.stockMovement.create({
      data: {
        id,
        productId,
        locationId,
        kind: 'WASTE',
        quantityDelta: new Prisma.Decimal(quantity).negated(),
        usageReason: note,
        actorUserId: actorId,
        occurredAt: now,
      },
    });
  }
  await tx.auditEvent.create({
    data: {
      actorUserId: actorId,
      action: waste ? 'stock.waste' : 'recipe.version',
      targetType: waste ? 'StockMovement' : 'IngredientVersion',
      targetId: id,
      changes: {
        productId,
        serviceId,
        quantity,
        unit,
        reason: note,
        effectiveOn: waste ? null : String(b.effectiveOn),
      },
    },
  });
  return { id };
}
