import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import type { CustomerFields, parseCustomerQuery } from './customer.dto';

const pageSize = 20;
const summarySelect = {
  id: true,
  displayName: true,
  phone: true,
  archivedAt: true,
} as const;
const profileSelect = {
  ...summarySelect,
  email: true,
  updatedAt: true,
} as const;

function toProfile({
  updatedAt,
  ...fields
}: Prisma.CustomerGetPayload<{ select: typeof profileSelect }>) {
  return { ...fields, revision: updatedAt.toISOString() };
}

function customerSearch(search: string): Prisma.CustomerWhereInput {
  if (!search) return {};
  const literal = search.replace(/[\\%_]/g, '\\$&');
  const matches: Prisma.CustomerWhereInput[] = [
    { displayName: { contains: literal, mode: 'insensitive' } },
  ];
  const digits = search.replace(/[+ ().-]/g, '');
  if (/^\d{3,}$/.test(digits)) {
    const variants = new Set([digits]);
    if (digits.startsWith('00')) variants.add(digits.slice(2));
    else if (/^0[1-9]/.test(digits)) variants.add(`94${digits.slice(1)}`);
    else if (/^94[1-9]/.test(digits)) variants.add(`0${digits.slice(2)}`);
    matches.push(
      ...Array.from(variants, (contains) => ({
        normalizedPhone: { contains },
      })),
    );
  }
  return { OR: matches };
}

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async list({
    archived,
    page,
    search,
  }: ReturnType<typeof parseCustomerQuery>) {
    try {
      const rows = await this.prisma.client.customer.findMany({
        where: {
          archivedAt: archived ? { not: null } : null,
          ...customerSearch(search),
        },
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
        select: summarySelect,
      });
      return {
        items: rows.slice(0, pageSize),
        page,
        hasNext: rows.length > pageSize,
      };
    } catch {
      throw new ServiceUnavailableException(
        'Customer directory is unavailable',
      );
    }
  }

  async get(id: string) {
    const row = await this.prisma.client.customer
      .findUnique({ where: { id }, select: profileSelect })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Customer profile is unavailable',
        );
      });
    if (!row) throw new NotFoundException('Customer profile not found');
    return toProfile(row);
  }

  async create(fields: CustomerFields, actorUserId: string) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const row = await tx.customer.create({
          data: fields,
          select: profileSelect,
        });
        await this.audit(tx, actorUserId, 'customer.created', row.id);
        return toProfile(row);
      });
    } catch {
      throw new ServiceUnavailableException(
        'Could not create the customer profile',
      );
    }
  }

  async change(
    id: string,
    revision: string,
    actorUserId: string,
    fields: CustomerFields | null,
  ) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const current = await tx.customer.findUnique({
          where: { id },
          select: profileSelect,
        });
        if (!current) throw new NotFoundException('Customer profile not found');
        if (current.archivedAt) {
          if (!fields) return toProfile(current);
          throw new ConflictException('This customer profile is archived');
        }
        const stale = new ConflictException(
          'Reload the customer profile before saving',
        );
        if (current.updatedAt.toISOString() !== revision) throw stale;
        const updatedAt = new Date(
          Math.max(Date.now(), current.updatedAt.getTime() + 1),
        );
        const write = await tx.customer.updateMany({
          where: { id, archivedAt: null, updatedAt: current.updatedAt },
          data: { ...(fields ?? { archivedAt: updatedAt }), updatedAt },
        });
        if (write.count !== 1) throw stale;
        const row = await tx.customer.findUniqueOrThrow({
          where: { id },
          select: profileSelect,
        });
        await this.audit(
          tx,
          actorUserId,
          fields ? 'customer.updated' : 'customer.archived',
          id,
        );
        return toProfile(row);
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Could not save the customer profile',
      );
    }
  }

  private audit(
    tx: Prisma.TransactionClient,
    actorUserId: string,
    action: string,
    targetId: string,
  ) {
    return tx.auditEvent.create({
      data: { actorUserId, action, targetType: 'Customer', targetId },
    });
  }
}
