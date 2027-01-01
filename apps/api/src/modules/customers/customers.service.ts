import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { saleNumber } from '../checkout/sale-amounts';
import { Prisma } from '../../generated/prisma/client';
import type {
  parseCare,
  CustomerFields,
  parseCustomerQuery,
  parseHistoryQuery,
} from './customer.dto';

// Never expose database diagnostics containing private notes to the HTTP logger.
function careFailure(error: unknown): never {
  if (error instanceof HttpException) throw error;
  throw new ServiceUnavailableException(
    'Private customer record is unavailable',
  );
}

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

  async history(
    customerId: string,
    { salesPage, visitsPage }: ReturnType<typeof parseHistoryQuery>,
  ) {
    const limit = 5;
    const sales = { customerId, status: 'POSTED' } as const;
    try {
      // Keep the all-time total and both lists consistent if a checkout posts during the read.
      return await this.prisma.client.$transaction(
        async (tx) => {
          if (
            !(await tx.customer.findUnique({
              where: { id: customerId },
              select: { id: true },
            }))
          )
            throw new NotFoundException('Customer profile not found');
          const totals = await tx.sale.aggregate({
            where: sales,
            _sum: { total: true },
            _count: true,
          });
          const refunds = await tx.saleReversal.aggregate({
            where: { sale: sales },
            _sum: { total: true },
          });
          const purchases = await tx.sale.findMany({
            where: sales,
            orderBy: [{ postedAt: 'desc' }, { id: 'desc' }],
            skip: (salesPage - 1) * limit,
            take: limit,
            select: {
              id: true,
              reversals: { select: { total: true } },
              receiptNumber: true,
              postedAt: true,
              total: true,
              lines: {
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                select: {
                  nameSnapshot: true,
                  productId: true,
                  quantity: true,
                  unitSnapshot: true,
                  netAmount: true,
                },
              },
            },
          });
          const visits = await tx.appointmentService.findMany({
            where: { appointment: { customerId } },
            orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
            skip: (visitsPage - 1) * limit,
            take: limit + 1,
            select: {
              appointmentId: true,
              startsAt: true,
              serviceNameSnapshot: true,
              staff: { select: { displayName: true } },
              appointment: { select: { status: true, source: true } },
            },
          });
          return {
            currency: 'LKR',
            totalSpent:
              totals._sum.total?.minus(refunds._sum.total ?? 0).toFixed(2) ??
              '0.00',
            saleCount: totals._count,
            sales: {
              page: salesPage,
              hasNext: salesPage * limit < totals._count,
              items: purchases.map((sale) => ({
                id: sale.id,
                receiptNumber: saleNumber(sale.receiptNumber),
                postedAt: sale.postedAt,
                total: sale.total!.toFixed(2),
                ...(sale.reversals.length
                  ? {
                      remaining: sale.reversals
                        .reduce((n, r) => n.minus(r.total), sale.total!)
                        .toFixed(2),
                    }
                  : {}),
                lines: sale.lines.map((line) => ({
                  name: line.nameSnapshot,
                  kind: line.productId ? 'product' : 'service',
                  quantity: line.quantity.toString(),
                  unit: line.unitSnapshot,
                  net: line.netAmount!.toFixed(2),
                })),
              })),
            },
            visits: {
              page: visitsPage,
              hasNext: visits.length > limit,
              items: visits.slice(0, limit).map((visit) => ({
                appointmentId: visit.appointmentId,
                startsAt: visit.startsAt,
                service: visit.serviceNameSnapshot,
                staff: visit.staff.displayName,
                status: visit.appointment.status,
                source: visit.appointment.source,
              })),
            },
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Customer history is unavailable');
    }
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

  async care(id: string, actor: string, page: number) {
    return this.prisma.client
      .$transaction(
        async (tx) => {
          const customer = await tx.customer.findUnique({
            where: { id },
            select: {
              updatedAt: true,
              archivedAt: true,
              care: {
                select: {
                  birthDate: true,
                  allergies: true,
                  skinNotes: true,
                  consentAt: true,
                },
              },
            },
          });
          if (!customer) throw new NotFoundException();
          const rows = await tx.appointmentService.findMany({
            where: { appointment: { customerId: id, status: 'COMPLETED' } },
            select: {
              id: true,
              serviceNameSnapshot: true,
              startsAt: true,
              staff: { select: { displayName: true } },
              treatment: {
                select: {
                  formula: true,
                  colourCode: true,
                  notes: true,
                  consentAt: true,
                },
              },
            },
            orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
            skip: (page - 1) * 5,
            take: 6,
          });
          await this.audit(tx, actor, 'customer.care.read', id);
          return {
            revision: customer.updatedAt.toISOString(),
            archived: !!customer.archivedAt,
            profile: customer.care,
            items: rows.slice(0, 5),
            page,
            hasNext: rows.length > 5,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      )
      .catch(careFailure);
  }

  async saveCare(
    id: string,
    actor: string,
    command: ReturnType<typeof parseCare>,
  ) {
    return this.prisma.client
      .$transaction(async (tx) => {
        const customer = await tx.customer.findUnique({
          where: { id },
          select: { updatedAt: true, archivedAt: true },
        });
        if (!customer) throw new NotFoundException();
        const conflict = new ConflictException(
          'Reload the customer before saving',
        );
        if (
          customer.updatedAt.toISOString() !== command.revision ||
          (customer.archivedAt && command.kind !== 'withdraw')
        )
          throw conflict;
        const write = await tx.customer.updateMany({
          where: { id, updatedAt: customer.updatedAt },
          data: {
            updatedAt: new Date(
              Math.max(Date.now(), customer.updatedAt.getTime() + 1),
            ),
          },
        });
        if (!write.count) throw conflict;
        const consentAt = new Date();
        if (command.kind === 'withdraw') {
          await tx.treatmentRecord.deleteMany({
            where: { line: { appointment: { customerId: id } } },
          });
          await tx.customerCare.deleteMany({ where: { customerId: id } });
        } else if (command.kind === 'profile') {
          const data = { ...command.data, consentAt };
          await tx.customerCare.upsert({
            where: { customerId: id },
            create: { customerId: id, ...data },
            update: data,
          });
        } else {
          const lineId = command.lineId;
          const line = await tx.appointmentService.findFirst({
            where: {
              id: lineId,
              appointment: { customerId: id, status: 'COMPLETED' },
            },
            select: { id: true },
          });
          if (!line) throw new NotFoundException();
          const data = { ...command.data, consentAt };
          await tx.treatmentRecord.upsert({
            where: { lineId },
            create: { lineId, ...data },
            update: data,
          });
        }
        await this.audit(tx, actor, 'customer.care.' + command.kind, id);
        return { saved: true };
      })
      .catch(careFailure);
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
