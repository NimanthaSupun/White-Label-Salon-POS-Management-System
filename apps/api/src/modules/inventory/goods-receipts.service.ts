import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { salonClock } from '../schedule-clock';
import type {
  parseLine,
  parseReceiptCreate,
  parseReceiptHeader,
  parseReceiptList,
} from './inventory.dto';

const pageSize = 20;
const maxLines = 50;
const maxTotal = new Prisma.Decimal('999999999999.99');
const currency = 'LKR';

const headerSelect = {
  id: true,
  supplierId: true,
  supplierReference: true,
  supplierNameSnapshot: true,
  receivedOn: true,
  status: true,
  receiptNumber: true,
  totalCost: true,
  updatedAt: true,
  postedAt: true,
  postingRevision: true,
  supplier: { select: { name: true } },
} satisfies Prisma.GoodsReceiptSelect;
const lineSelect = {
  id: true,
  lineNumber: true,
  productId: true,
  locationId: true,
  quantity: true,
  unitCost: true,
  lotNumber: true,
  expiresOn: true,
  sellingPriceSnapshot: true,
  productNameSnapshot: true,
  skuSnapshot: true,
  unitSnapshot: true,
} satisfies Prisma.GoodsReceiptLineSelect;
const receiptSelect = {
  ...headerSelect,
  lines: { select: lineSelect, orderBy: { lineNumber: 'asc' } },
} satisfies Prisma.GoodsReceiptSelect;
const productSelect = {
  id: true,
  name: true,
  sku: true,
  unit: true,
  sellingPrice: true,
  active: true,
} as const;

type Header = Prisma.GoodsReceiptGetPayload<{ select: typeof headerSelect }>;
type Receipt = Prisma.GoodsReceiptGetPayload<{ select: typeof receiptSelect }>;
type Product = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

function summary(row: Header) {
  return {
    id: row.id,
    status: row.status,
    supplierId: row.supplierId,
    supplierReference: row.supplierReference,
    supplierName: row.supplierNameSnapshot ?? row.supplier.name,
    receivedOn: row.receivedOn.toISOString().slice(0, 10),
    receiptNumber: receiptNumber(row.receiptNumber),
    totalCost: row.totalCost?.toFixed(2) ?? null,
    postedAt: row.postedAt,
  };
}

export function receiptNumber(number: bigint | null) {
  return number === null ? null : `GRN-${number.toString().padStart(6, '0')}`;
}

function lineAmount(line: {
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
}) {
  return line.quantity
    .times(line.unitCost)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

function sumLines(lines: Receipt['lines']) {
  return lines.reduce(
    (sum, line) => sum.plus(lineAmount(line)),
    new Prisma.Decimal(0),
  );
}

function receipt(row: Receipt) {
  return {
    ...summary(row),
    revision: row.updatedAt.toISOString(),
    draftTotal: row.status === 'DRAFT' ? sumLines(row.lines).toFixed(2) : null,
    currency,
    lines: row.lines.map((line) => ({
      id: line.id,
      productId: line.productId,
      productName: line.productNameSnapshot,
      sku: line.skuSnapshot,
      unit: line.unitSnapshot,
      quantity: line.quantity.toFixed(3),
      lotNumber: line.lotNumber,
      expiresOn: line.expiresOn?.toISOString().slice(0, 10) ?? null,
      unitCost: line.unitCost.toFixed(2),
      sellingPrice: line.sellingPriceSnapshot.toFixed(2),
      lineTotal: lineAmount(line).toFixed(2),
    })),
  };
}

function snapshots(product: Product) {
  return {
    productNameSnapshot: product.name,
    skuSnapshot: product.sku,
    unitSnapshot: product.unit,
    sellingPriceSnapshot: product.sellingPrice,
  };
}

function conflict(code: string, message: string) {
  return new ConflictException({ code, message });
}

function checkDraft(row: Receipt, revision: string) {
  if (row.status === 'POSTED')
    throw conflict('receipt_posted', 'The goods receipt has already posted');
  if (row.updatedAt.toISOString() !== revision)
    throw conflict(
      'receipt_stale',
      'The goods receipt changed. Reload it before continuing',
    );
}

function nextRevision(row: Receipt) {
  return new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1));
}

@Injectable()
export class GoodsReceiptsService {
  constructor(private readonly prisma: PrismaService) {}

  async list({ status, page }: ReturnType<typeof parseReceiptList>) {
    const rows = await this.prisma.client.goodsReceipt
      .findMany({
        where: { status },
        select: headerSelect,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
      })
      .catch(() => {
        throw new ServiceUnavailableException('Goods receipts are unavailable');
      });
    return {
      items: rows.slice(0, pageSize).map(summary),
      page,
      hasNext: rows.length > pageSize,
      currency,
    };
  }

  async get(id: string) {
    const row = await this.prisma.client.goodsReceipt
      .findUnique({
        where: { id },
        select: receiptSelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException('Goods receipt is unavailable');
      });
    if (!row) throw new NotFoundException('Goods receipt not found');
    return receipt(row);
  }

  async suppliers() {
    const suppliers = await this.prisma.client.supplier
      .findMany({
        where: { archivedAt: null },
        select: { id: true, name: true, phone: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Supplier options are unavailable',
        );
      });
    return { suppliers, today: salonClock().date.toISOString().slice(0, 10) };
  }

  async create(
    { requestId, ...fields }: ReturnType<typeof parseReceiptCreate>,
    actor: string,
  ) {
    const withCreator = { ...receiptSelect, createdByUserId: true } as const;
    const replay = (
      existing: Prisma.GoodsReceiptGetPayload<{ select: typeof withCreator }>,
    ) => {
      if (existing.createdByUserId !== actor)
        throw conflict('receipt_request_used', 'Choose a new request');
      if (
        existing.supplierId !== fields.supplierId ||
        existing.receivedOn.getTime() !== fields.receivedOn.getTime() ||
        existing.supplierReference !== fields.supplierReference
      )
        throw conflict(
          'receipt_request_used',
          'This request already saved a goods receipt',
        );
      return receipt(existing);
    };
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const existing = await tx.goodsReceipt.findUnique({
          where: { id: requestId },
          select: withCreator,
        });
        if (existing) return replay(existing);
        await this.activeSupplier(tx, fields.supplierId);
        const saved = await tx.goodsReceipt.create({
          data: { ...fields, id: requestId, createdByUserId: actor },
          select: receiptSelect,
        });
        await tx.auditEvent.create({
          data: {
            action: 'goods_receipt.created',
            actorUserId: actor,
            targetType: 'GoodsReceipt',
            targetId: saved.id,
          },
        });
        return receipt(saved);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.client.goodsReceipt
          .findUnique({
            where: { id: requestId },
            select: withCreator,
          })
          .catch(() => null);
        if (existing) return replay(existing);
      }
      throw new ServiceUnavailableException(
        'Could not confirm the goods receipt',
      );
    }
  }

  updateHeader(
    id: string,
    { fields, revision }: ReturnType<typeof parseReceiptHeader>,
  ) {
    return this.withReceipt(id, async (tx, row) => {
      checkDraft(row, revision);
      await this.activeSupplier(tx, fields.supplierId);
      return receipt(
        await tx.goodsReceipt.update({
          where: { id },
          data: { ...fields, updatedAt: nextRevision(row) },
          select: receiptSelect,
        }),
      );
    });
  }

  addLine(id: string, input: ReturnType<typeof parseLine>) {
    return this.withReceipt(id, async (tx, row) => {
      const existing = row.lines.find((line) => line.id === input.requestId);
      if (existing) {
        if (
          existing.productId === input.productId &&
          existing.quantity.eq(input.quantity) &&
          existing.unitCost.eq(input.unitCost) &&
          existing.lotNumber === (input.lotNumber ?? null) &&
          existing.expiresOn?.getTime() === input.expiresOn?.getTime()
        )
          return receipt(row);
        throw conflict(
          'receipt_request_used',
          'This request already added a receipt line',
        );
      }
      checkDraft(row, input.revision);
      if (row.lines.length >= maxLines)
        throw conflict(
          'receipt_line_limit',
          'A goods receipt can contain up to 50 lines',
        );
      const product = await tx.product.findUnique({
        where: { id: input.productId },
        select: productSelect,
      });
      if (!product?.active)
        throw conflict('receipt_product', 'Select an active product');
      const location = await tx.stockLocation.findUnique({
        where: { code: 'RETAIL', archivedAt: null },
        select: { id: true },
      });
      if (!location)
        throw new ServiceUnavailableException(
          'Retail stock location is unavailable',
        );
      await tx.goodsReceiptLine.create({
        data: {
          ...snapshots(product),
          id: input.requestId,
          receiptId: id,
          lineNumber: (row.lines.at(-1)?.lineNumber ?? 0) + 1,
          productId: product.id,
          locationId: location.id,
          quantity: input.quantity,
          unitCost: input.unitCost,
          lotNumber: input.lotNumber ?? null,
          expiresOn: input.expiresOn ?? null,
        },
      });
      return this.touch(tx, row);
    });
  }

  removeLine(id: string, lineId: string, revision: string) {
    return this.withReceipt(id, async (tx, row) => {
      checkDraft(row, revision);
      const line = row.lines.find((item) => item.id === lineId);
      if (!line) throw new NotFoundException('Receipt line not found');
      await tx.goodsReceiptLine.delete({ where: { id: line.id } });
      return this.touch(tx, row);
    });
  }

  post(id: string, revision: string, actor: string) {
    return this.withReceipt(id, async (tx, row) => {
      if (
        row.status === 'POSTED' &&
        row.postingRevision?.toISOString() === revision
      )
        return receipt(row);
      checkDraft(row, revision);
      if (!row.lines.length)
        throw conflict(
          'receipt_empty',
          'Add at least one product before posting',
        );
      const totalCost = sumLines(row.lines);
      if (totalCost.gt(maxTotal))
        throw conflict(
          'receipt_total',
          'The receipt exceeds the maximum total',
        );
      const supplier = await this.activeSupplier(tx, row.supplierId);
      const productIds = [...new Set(row.lines.map((line) => line.productId))];
      await tx.$queryRaw`SELECT id FROM products WHERE id IN (${Prisma.join(productIds.map((productId) => Prisma.sql`${productId}::uuid`))}) ORDER BY id FOR UPDATE`;
      const products = new Map(
        (
          await tx.product.findMany({
            where: { id: { in: productIds }, active: true },
            select: productSelect,
          })
        ).map((product) => [product.id, product]),
      );
      if (products.size !== productIds.length)
        throw conflict(
          'receipt_product',
          'Remove inactive products before posting',
        );
      const [location] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM stock_locations WHERE code = 'RETAIL' AND archived_at IS NULL FOR SHARE`;
      if (
        !location ||
        row.lines.some((line) => line.locationId !== location.id)
      )
        throw new ServiceUnavailableException(
          'Retail stock location is unavailable',
        );

      for (const line of row.lines) {
        const product = products.get(line.productId);
        if (!product)
          throw conflict(
            'receipt_product',
            'Remove inactive products before posting',
          );
        if (product.unit !== line.unitSnapshot)
          throw conflict(
            'receipt_product_unit',
            'A product’s selling unit changed. Remove the line and enter the quantity in its new unit',
          );
        await tx.goodsReceiptLine.update({
          where: { id: line.id },
          data: snapshots(product),
        });
      }
      const [number] = await tx.$queryRaw<
        { value: bigint }[]
      >`SELECT nextval('goods_receipt_number_seq') AS value`;
      const postedAt = nextRevision(row);
      const today = salonClock(postedAt).date;
      if (
        row.lines.some(
          (l) =>
            l.expiresOn &&
            (l.expiresOn < today || l.expiresOn < row.receivedOn),
        )
      )
        throw conflict(
          'receipt_expired',
          'Remove expired stock before posting',
        );
      const saved = await tx.goodsReceipt.update({
        where: { id },
        data: {
          status: 'POSTED',
          totalCost,
          receiptNumber: number.value,
          supplierNameSnapshot: supplier.name,
          updatedAt: postedAt,
          postedAt,
          postingRevision: row.updatedAt,
          postedByUserId: actor,
        },
        select: receiptSelect,
      });
      await tx.stockMovement.createMany({
        data: saved.lines.map((line) => ({
          goodsReceiptLineId: line.id,
          productId: line.productId,
          locationId: line.locationId,
          quantityDelta: line.quantity,
          valueDelta: line.quantity.times(line.unitCost),
          occurredAt: postedAt,
          actorUserId: actor,
        })),
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: actor,
          action: 'goods_receipt.posted',
          targetType: 'GoodsReceipt',
          targetId: id,
          changes: {
            receiptNumber: receiptNumber(saved.receiptNumber),
            supplierId: saved.supplierId,
            totalCost: totalCost.toFixed(2),
            lines: saved.lines.length,
          },
        },
      });
      return receipt(saved);
    });
  }

  private async activeSupplier(tx: Prisma.TransactionClient, id: string) {
    const [row] = await tx.$queryRaw<
      { name: string }[]
    >`SELECT name FROM suppliers WHERE id = ${id}::uuid AND archived_at IS NULL FOR SHARE`;
    if (!row) throw conflict('receipt_supplier', 'Select an active supplier');
    return row;
  }

  private async touch(tx: Prisma.TransactionClient, row: Receipt) {
    return receipt(
      await tx.goodsReceipt.update({
        where: { id: row.id },
        data: { updatedAt: nextRevision(row) },
        select: receiptSelect,
      }),
    );
  }

  private async withReceipt<T>(
    id: string,
    run: (tx: Prisma.TransactionClient, row: Receipt) => Promise<T>,
  ) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM goods_receipts WHERE id = ${id}::uuid FOR UPDATE`;
          const row = await tx.goodsReceipt.findUnique({
            where: { id },
            select: receiptSelect,
          });
          if (!row) throw new NotFoundException('Goods receipt not found');
          return run(tx, row);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          timeout: 10000,
        },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Could not confirm the goods receipt change',
      );
    }
  }
}
