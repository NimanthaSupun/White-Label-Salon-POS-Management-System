import {
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { saleNumber } from '../checkout/sale-amounts';
import { receiptNumber } from './goods-receipts.service';
import type { parseLowStockList, parseMovementList } from './inventory.dto';

const pageSize = 20;
const retailKind = 'RETAIL';

type LowStockRow = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  onHand: Prisma.Decimal;
  reorderLevel: Prisma.Decimal;
};

@Injectable()
export class StockService {
  constructor(private readonly prisma: PrismaService) {}

  async lowStock({ search, page }: ReturnType<typeof parseLowStockList>) {
    const term = `%${search}%`;
    const searchCondition = search
      ? Prisma.sql`AND (name ILIKE ${term} OR sku ILIKE ${term} OR barcode ILIKE ${term})`
      : Prisma.empty;
    try {
      const rows = await this.prisma.client.$queryRaw<LowStockRow[]>`
        WITH candidates AS (
          SELECT id, name, sku, unit, reorder_level FROM products WHERE active ${searchCondition}
        ), balances AS (
          SELECT m.product_id, SUM(m.quantity_delta) AS quantity
          FROM stock_movements m
          JOIN stock_locations l ON l.id = m.location_id AND l.kind = ${retailKind}
          JOIN candidates p ON p.id = m.product_id
          GROUP BY m.product_id
        )
        SELECT p.id, p.name, p.sku, p.unit,
               COALESCE(b.quantity, 0) AS "onHand", p.reorder_level AS "reorderLevel"
        FROM candidates p LEFT JOIN balances b ON b.product_id = p.id
        WHERE COALESCE(b.quantity, 0) <= p.reorder_level
        ORDER BY (COALESCE(b.quantity, 0) <= 0) DESC, p.name, p.id
        LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}
      `;
      return {
        items: rows
          .slice(0, pageSize)
          .map(({ onHand, reorderLevel, ...product }) => ({
            ...product,
            onHand: onHand.toFixed(3),
            reorderLevel: reorderLevel.toFixed(3),
            status: onHand.lte(0) ? 'OUT_OF_STOCK' : 'LOW_STOCK',
          })),
        page,
        hasNext: rows.length > pageSize,
      };
    } catch {
      throw new ServiceUnavailableException(
        'Low-stock products are unavailable',
      );
    }
  }

  async movements({ page, productId }: ReturnType<typeof parseMovementList>) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          const product = productId
            ? await tx.product.findUnique({
                where: { id: productId },
                select: { id: true, name: true, sku: true, unit: true },
              })
            : null;
          if (productId && !product)
            throw new NotFoundException('Product not found');
          const where = { productId, location: { kind: retailKind } };
          const rows = await tx.stockMovement.findMany({
            where,
            orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
            skip: (page - 1) * pageSize,
            take: pageSize + 1,
            select: {
              id: true,
              productId: true,
              quantityDelta: true,
              occurredAt: true,
              kind: true,
              location: { select: { name: true } },
              change: {
                select: {
                  kind: true,
                  unit: true,
                  product: { select: { sku: true, name: true } },
                },
              },
              returned: {
                select: {
                  line: {
                    select: {
                      nameSnapshot: true,
                      unitSnapshot: true,
                      product: { select: { sku: true } },
                      sale: { select: { id: true, receiptNumber: true } },
                    },
                  },
                },
              },
              saleLine: {
                select: {
                  nameSnapshot: true,
                  unitSnapshot: true,
                  product: { select: { sku: true } },
                  sale: { select: { id: true, receiptNumber: true } },
                },
              },
              line: {
                select: {
                  productNameSnapshot: true,
                  skuSnapshot: true,
                  unitSnapshot: true,
                  receipt: { select: { id: true, receiptNumber: true } },
                },
              },
            },
          });
          const sum = productId
            ? await tx.stockMovement.aggregate({
                where,
                _sum: { quantityDelta: true },
              })
            : null;
          return {
            product,
            onHand: sum
              ? (sum._sum.quantityDelta?.toFixed(3) ?? '0.000')
              : null,
            page,
            hasNext: rows.length > pageSize,
            items: rows.slice(0, pageSize).map((row) => ({
              id: row.id,
              kind: row.change?.kind ?? row.kind,
              productId: row.productId,
              productName:
                row.change?.product.name ??
                row.line?.productNameSnapshot ??
                (row.saleLine ?? row.returned?.line)!.nameSnapshot,
              sku:
                row.change?.product.sku ??
                row.line?.skuSnapshot ??
                (row.saleLine ?? row.returned?.line)!.product!.sku,
              unit:
                row.change?.unit ??
                row.line?.unitSnapshot ??
                (row.saleLine ?? row.returned?.line)!.unitSnapshot,
              location: row.location.name,
              quantity: row.quantityDelta.toFixed(3),
              occurredAt: row.occurredAt,
              receiptId: row.line?.receipt.id ?? null,
              receiptNumber: receiptNumber(
                row.line?.receipt.receiptNumber ?? null,
              ),
              saleId: (row.saleLine ?? row.returned?.line)?.sale.id ?? null,
              saleReceiptNumber: saleNumber(
                (row.saleLine ?? row.returned?.line)?.sale.receiptNumber ??
                  null,
              ),
            })),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Stock history is unavailable');
    }
  }
}
