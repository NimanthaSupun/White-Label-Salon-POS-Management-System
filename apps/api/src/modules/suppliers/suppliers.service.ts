import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import type { parseSupplierCreate, parseSupplierQuery } from './supplier.dto';

const pageSize = 20;
const summary = {
  id: true,
  name: true,
  phone: true,
  archivedAt: true,
} as const;
const profile = {
  ...summary,
  email: true,
  address: true,
  updatedAt: true,
} as const;

type SupplierProfile = Prisma.SupplierGetPayload<{ select: typeof profile }>;
type Fields = ReturnType<typeof parseSupplierCreate>['fields'];
type Change = { fields: Fields } | { archived: boolean };

function toProfile({ updatedAt, ...row }: SupplierProfile) {
  return { ...row, revision: updatedAt.toISOString() };
}

@Injectable()
export class SuppliersService {
  constructor(private readonly prisma: PrismaService) {}

  async list({
    archived,
    page,
    search,
  }: ReturnType<typeof parseSupplierQuery>) {
    const rows = await this.prisma.client.supplier
      .findMany({
        where: {
          archivedAt: archived ? { not: null } : null,
          ...(search && { name: { contains: search, mode: 'insensitive' } }),
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
        select: summary,
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Supplier directory is unavailable',
        );
      });
    return {
      items: rows.slice(0, pageSize),
      page,
      hasNext: rows.length > pageSize,
    };
  }

  async get(id: string) {
    const supplier = await this.prisma.client.supplier
      .findUnique({
        where: { id },
        select: profile,
      })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Supplier profile is unavailable',
        );
      });
    if (!supplier) throw new NotFoundException('Supplier not found');
    return toProfile(supplier);
  }

  async create(
    { fields, requestId }: ReturnType<typeof parseSupplierCreate>,
    actorUserId: string,
  ) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        // A supplied request UUID is also the new resource ID, so retries cannot create duplicates.
        const supplier = await tx.supplier.create({
          data: { ...fields, id: requestId },
          select: profile,
        });
        await this.audit(tx, actorUserId, 'supplier.created', supplier.id);
        return toProfile(supplier);
      });
    } catch (error) {
      if (
        requestId &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const current = await this.get(requestId);
        if (
          current.name === fields.name &&
          current.phone === fields.phone &&
          current.email === fields.email &&
          current.address === fields.address
        )
          return current;
        throw new ConflictException({
          code: 'supplier_request_used',
          message: 'This request already saved a different supplier',
        });
      }
      throw new ServiceUnavailableException(
        'Could not confirm the new supplier',
      );
    }
  }

  async change(
    id: string,
    expectedRevision: string,
    change: Change,
    actorUserId: string,
  ) {
    try {
      return await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM suppliers WHERE id = ${id}::uuid FOR UPDATE`;
          const supplier = await tx.supplier.findUnique({
            where: { id },
            select: profile,
          });
          if (!supplier) throw new NotFoundException('Supplier not found');
          if (
            'archived' in change &&
            Boolean(supplier.archivedAt) === change.archived
          )
            return toProfile(supplier);
          if (supplier.updatedAt.toISOString() !== expectedRevision)
            throw new ConflictException({
              code: 'supplier_stale',
              message: 'The supplier profile already changed',
            });
          if ('fields' in change && supplier.archivedAt)
            throw new ConflictException({
              code: 'supplier_archived',
              message: 'Restore this supplier before editing',
            });

          const updatedAt = new Date(
            Math.max(Date.now(), supplier.updatedAt.getTime() + 1),
          );
          const data =
            'fields' in change
              ? change.fields
              : { archivedAt: change.archived ? updatedAt : null };
          const updated = await tx.supplier.update({
            where: { id },
            data: { ...data, updatedAt },
            select: profile,
          });
          const action =
            'fields' in change
              ? 'supplier.updated'
              : change.archived
                ? 'supplier.archived'
                : 'supplier.restored';
          await this.audit(tx, actorUserId, action, id);
          return toProfile(updated);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Could not confirm the supplier change',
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
      data: { actorUserId, action, targetType: 'Supplier', targetId },
    });
  }
}
