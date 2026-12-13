import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import type {
  parseCatalogQuery,
  parseCategoryCreate,
  parseServiceCreate,
} from './catalog.dto';

const pageSize = 20;
const currency = 'LKR';
const categorySelect = {
  id: true,
  name: true,
  sortOrder: true,
  active: true,
  updatedAt: true,
} as const;
const serviceSelect = {
  id: true,
  categoryId: true,
  code: true,
  name: true,
  durationMinutes: true,
  priceMode: true,
  basePrice: true,
  active: true,
  updatedAt: true,
  category: { select: { name: true } },
} as const;
type CategoryRecord = Prisma.ServiceCategoryGetPayload<{
  select: typeof categorySelect;
}>;
type ServiceRecord = Prisma.ServiceGetPayload<{ select: typeof serviceSelect }>;

function toCategory({ updatedAt, ...fields }: CategoryRecord) {
  return { ...fields, revision: updatedAt.toISOString() };
}

function toService({
  updatedAt,
  basePrice,
  category,
  ...fields
}: ServiceRecord) {
  return {
    ...fields,
    categoryName: category.name,
    basePrice: basePrice.toFixed(2),
    revision: updatedAt.toISOString(),
  };
}

function priceAudit(row: ServiceRecord) {
  return { basePrice: row.basePrice.toFixed(2), priceMode: row.priceMode };
}

function paginated<T>(rows: T[], page: number) {
  return {
    items: rows.slice(0, pageSize),
    hasNext: rows.length > pageSize,
    page,
  };
}

function conflict(code: string, message: string) {
  return new ConflictException({ code, message });
}

function nextRevision(updatedAt: Date, revision: string) {
  if (updatedAt.toISOString() !== revision)
    throw conflict('catalog_stale', 'This entry changed. Reload before saving');
  return new Date(Math.max(Date.now(), updatedAt.getTime() + 1));
}

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async listCategories({
    active,
    search,
    page,
  }: ReturnType<typeof parseCatalogQuery>) {
    const rows = await this.prisma.client.serviceCategory
      .findMany({
        where: {
          active,
          ...(search && { name: { contains: search, mode: 'insensitive' } }),
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
        select: categorySelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Service categories are unavailable',
        );
      });
    return paginated(rows.map(toCategory), page);
  }

  async listServices({
    active,
    search,
    page,
  }: ReturnType<typeof parseCatalogQuery>) {
    const contains = { contains: search, mode: 'insensitive' as const };
    const rows = await this.prisma.client.service
      .findMany({
        where: {
          active,
          ...(search && { OR: [{ name: contains }, { code: contains }] }),
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
        select: serviceSelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException('Services are unavailable');
      });
    return { ...paginated(rows.map(toService), page), currency };
  }

  async getCategory(id: string) {
    const row = await this.prisma.client.serviceCategory
      .findUnique({
        where: { id },
        select: categorySelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Service category is unavailable',
        );
      });
    if (!row) throw new NotFoundException('Service category not found');
    return toCategory(row);
  }

  async getService(id: string) {
    const row = await this.prisma.client.service
      .findUnique({
        where: { id },
        select: serviceSelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException('Service is unavailable');
      });
    if (!row) throw new NotFoundException('Service not found');
    return { ...toService(row), currency };
  }

  async serviceOptions() {
    const categories = await this.prisma.client.serviceCategory
      .findMany({
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, active: true },
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Service options are unavailable',
        );
      });
    return { categories, currency };
  }

  async saveCategory(
    fields: ReturnType<typeof parseCategoryCreate>,
    actorUserId: string,
    edit?: { id: string; revision: string },
  ) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        let row: CategoryRecord;
        if (edit) {
          const current = await this.lockCategory(tx, edit.id);
          const updatedAt = nextRevision(current.updatedAt, edit.revision);
          if (
            current.active &&
            !fields.active &&
            (await tx.service.findFirst({
              where: { categoryId: edit.id, active: true },
              select: { id: true },
            }))
          ) {
            throw conflict(
              'catalog_category_in_use',
              'Move or deactivate this category’s active services first',
            );
          }
          row = await tx.serviceCategory.update({
            where: { id: edit.id },
            data: { ...fields, updatedAt },
            select: categorySelect,
          });
        } else {
          row = await tx.serviceCategory.create({
            data: fields,
            select: categorySelect,
          });
        }
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: edit
              ? 'catalog.category_updated'
              : 'catalog.category_created',
            targetType: 'ServiceCategory',
            targetId: row.id,
          },
        });
        return toCategory(row);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw conflict(
          'catalog_duplicate_name',
          'A category already uses this name',
        );
      throw new ServiceUnavailableException(
        'Could not save the service category',
      );
    }
  }

  async saveService(
    fields: ReturnType<typeof parseServiceCreate>,
    actorUserId: string,
    edit?: { id: string; revision: string },
  ) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const category = await this.lockCategory(tx, fields.categoryId);
        if (!category.active && fields.active)
          throw conflict(
            'catalog_inactive_category',
            'Select an active category for an active service',
          );
        let row: ServiceRecord;
        let previousPrice: ReturnType<typeof priceAudit> | null = null;
        if (edit) {
          const current = await tx.service.findUnique({
            where: { id: edit.id },
            select: serviceSelect,
          });
          if (!current) throw new NotFoundException('Service not found');
          const updatedAt = nextRevision(current.updatedAt, edit.revision);
          const update = await tx.service.updateMany({
            where: { id: edit.id, updatedAt: current.updatedAt },
            data: { ...fields, updatedAt },
          });
          if (update.count !== 1)
            throw conflict(
              'catalog_stale',
              'This entry changed. Reload before saving',
            );
          previousPrice = priceAudit(current);
          row = await tx.service.findUniqueOrThrow({
            where: { id: edit.id },
            select: serviceSelect,
          });
        } else {
          row = await tx.service.create({
            data: fields,
            select: serviceSelect,
          });
        }
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: edit
              ? 'catalog.service_updated'
              : 'catalog.service_created',
            targetType: 'Service',
            targetId: row.id,
            changes: { before: previousPrice, after: priceAudit(row) },
          },
        });
        return toService(row);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw conflict(
          'catalog_duplicate_code',
          'A service already uses this code',
        );
      throw new ServiceUnavailableException('Could not save the service');
    }
  }

  private async lockCategory(tx: Prisma.TransactionClient, id: string) {
    // Service writes and category deactivation take the same lock.
    const [row] = await tx.$queryRaw<{ active: boolean; updatedAt: Date }[]>`
      SELECT "active", "updated_at" AS "updatedAt"
      FROM "service_categories" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    if (!row) throw new NotFoundException('Service category not found');
    return row;
  }
}
