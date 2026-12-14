import {
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import type {
  parseCatalogQuery,
  parseProductCategoryCreate,
  parseProductCreate,
} from './catalog.dto';
import {
  conflict,
  currency,
  nextRevision,
  pageSize,
  paginated,
} from './catalog-policy';

const categorySelect = {
  id: true,
  name: true,
  active: true,
  updatedAt: true,
} as const;
const productSelect = {
  id: true,
  categoryId: true,
  sku: true,
  barcode: true,
  name: true,
  unit: true,
  sellingPrice: true,
  reorderLevel: true,
  active: true,
  updatedAt: true,
  category: { select: { name: true } },
} as const;

type CategoryRecord = Prisma.ProductCategoryGetPayload<{
  select: typeof categorySelect;
}>;
type ProductRecord = Prisma.ProductGetPayload<{ select: typeof productSelect }>;
type Query = ReturnType<typeof parseCatalogQuery>;
type Edit = { id: string; revision: string };

function categorySummary(row: CategoryRecord) {
  return {
    id: row.id,
    ...categoryAudit(row),
    revision: row.updatedAt.toISOString(),
  };
}

function categoryAudit({ name, active }: CategoryRecord) {
  return { name, active };
}

function productAudit(row: ProductRecord) {
  return {
    categoryId: row.categoryId,
    sku: row.sku,
    barcode: row.barcode,
    name: row.name,
    unit: row.unit,
    sellingPrice: row.sellingPrice.toFixed(2),
    reorderLevel: row.reorderLevel.toFixed(3),
    active: row.active,
  };
}

function productSummary(row: ProductRecord) {
  return {
    id: row.id,
    ...productAudit(row),
    categoryName: row.category?.name ?? null,
    revision: row.updatedAt.toISOString(),
  };
}

function rejectSave(error: unknown, entry: 'product' | 'category'): never {
  if (error instanceof HttpException) throw error;
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    if (entry === 'category')
      throw conflict(
        'retail_duplicate_category',
        'A product category already uses this name',
      );
    const meta = error.meta as
      | {
          driverAdapterError?: {
            cause?: { constraint?: { index?: string; fields?: string[] } };
          };
        }
      | undefined;
    const constraint = meta?.driverAdapterError?.cause?.constraint;
    if (
      constraint?.index === 'products_barcode_key' ||
      constraint?.fields?.includes('barcode')
    )
      throw conflict(
        'retail_duplicate_barcode',
        'A product already uses this barcode',
      );
    if (
      constraint?.index === 'products_sku_unique' ||
      constraint?.fields?.includes('sku')
    )
      throw conflict('retail_duplicate_sku', 'A product already uses this SKU');
    throw conflict(
      'retail_duplicate_product',
      'A product already uses this SKU or barcode',
    );
  }
  throw new ServiceUnavailableException(`Could not save the ${entry}`);
}

@Injectable()
export class RetailCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async listCategories({ active, search, page }: Query) {
    const rows = await this.prisma.client.productCategory
      .findMany({
        where: {
          active,
          ...(search && { name: { contains: search, mode: 'insensitive' } }),
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
        select: categorySelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Product categories are unavailable',
        );
      });
    return paginated(rows.map(categorySummary), page);
  }

  async listProducts({ active, search, page }: Query) {
    const contains = { contains: search, mode: 'insensitive' as const };
    const rows = await this.prisma.client.product
      .findMany({
        where: {
          active,
          ...(search && {
            OR: [{ name: contains }, { sku: contains }, { barcode: contains }],
          }),
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
        select: productSelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException('Products are unavailable');
      });
    return { ...paginated(rows.map(productSummary), page), currency };
  }

  async getCategory(id: string) {
    const row = await this.prisma.client.productCategory
      .findUnique({
        where: { id },
        select: categorySelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Product category is unavailable',
        );
      });
    if (!row) throw new NotFoundException('Product category not found');
    return categorySummary(row);
  }

  async getProduct(id: string) {
    const row = await this.prisma.client.product
      .findUnique({
        where: { id },
        select: productSelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException('Product is unavailable');
      });
    if (!row) throw new NotFoundException('Product not found');
    return { ...productSummary(row), currency };
  }

  async productOptions() {
    const categories = await this.prisma.client.productCategory
      .findMany({
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, active: true },
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Product options are unavailable',
        );
      });
    return { categories, currency };
  }

  async saveCategory(
    fields: ReturnType<typeof parseProductCategoryCreate>,
    actorUserId: string,
    edit?: Edit,
  ) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          let row: CategoryRecord;
          let before: ReturnType<typeof categoryAudit> | null = null;
          if (edit) {
            const current = await this.lockCategory(tx, edit.id, true);
            const updatedAt = nextRevision(current.updatedAt, edit.revision);
            if (
              current.active &&
              !fields.active &&
              (await tx.product.findFirst({
                where: { categoryId: edit.id, active: true },
                select: { id: true },
              }))
            ) {
              throw conflict(
                'retail_category_in_use',
                'Move or deactivate this category’s active products first',
              );
            }
            before = categoryAudit(current);
            row = await tx.productCategory.update({
              where: { id: edit.id },
              data: { ...fields, updatedAt },
              select: categorySelect,
            });
          } else {
            row = await tx.productCategory.create({
              data: fields,
              select: categorySelect,
            });
          }
          await tx.auditEvent.create({
            data: {
              actorUserId,
              action: edit
                ? 'catalog.product_category_updated'
                : 'catalog.product_category_created',
              targetType: 'ProductCategory',
              targetId: row.id,
              changes: { before, after: categoryAudit(row) },
            },
          });
          return categorySummary(row);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      rejectSave(error, 'category');
    }
  }

  async saveProduct(
    fields: ReturnType<typeof parseProductCreate>,
    actorUserId: string,
    edit?: Edit,
  ) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          if (fields.categoryId) {
            const category = await this.lockCategory(
              tx,
              fields.categoryId,
              false,
            );
            if (!category.active && fields.active)
              throw conflict(
                'retail_inactive_category',
                'Select an active category or leave the product uncategorized',
              );
          }
          let row: ProductRecord;
          let before: ReturnType<typeof productAudit> | null = null;
          if (edit) {
            // Receiving takes a shared product lock before it posts stock.
            await tx.$queryRaw`SELECT id FROM products WHERE id = ${edit.id}::uuid FOR UPDATE`;
            const current = await tx.product.findUnique({
              where: { id: edit.id },
              select: productSelect,
            });
            if (!current) throw new NotFoundException('Product not found');
            const updatedAt = nextRevision(current.updatedAt, edit.revision);
            if (
              current.unit !== fields.unit &&
              (await tx.stockMovement.findFirst({
                where: { productId: edit.id },
                select: { id: true },
              }))
            ) {
              throw conflict(
                'retail_product_unit_locked',
                'This product already has stock movements in its selling unit',
              );
            }
            const update = await tx.product.updateMany({
              where: { id: edit.id, updatedAt: current.updatedAt },
              data: { ...fields, updatedAt },
            });
            if (update.count !== 1)
              throw conflict(
                'catalog_stale',
                'This entry changed. Reload before saving',
              );
            before = productAudit(current);
            row = await tx.product.findUniqueOrThrow({
              where: { id: edit.id },
              select: productSelect,
            });
          } else {
            row = await tx.product.create({
              data: fields,
              select: productSelect,
            });
          }
          await tx.auditEvent.create({
            data: {
              actorUserId,
              action: edit
                ? 'catalog.product_updated'
                : 'catalog.product_created',
              targetType: 'Product',
              targetId: row.id,
              changes: { before, after: productAudit(row) },
            },
          });
          return { ...productSummary(row), currency };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      rejectSave(error, 'product');
    }
  }

  private async lockCategory(
    tx: Prisma.TransactionClient,
    categoryId: string,
    forEdit: boolean,
  ) {
    // Category deactivation waits for products being assigned to it.
    const lock = forEdit ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
    const [row] = await tx.$queryRaw<CategoryRecord[]>`
      SELECT id, name, active, updated_at AS "updatedAt"
      FROM product_categories WHERE id = ${categoryId}::uuid ${lock}
    `;
    if (!row) throw new NotFoundException('Product category not found');
    return row;
  }
}
