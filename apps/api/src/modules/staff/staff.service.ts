import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import type { parseStaffQuery, StaffFields } from './staff.dto';

const pageSize = 20;
const summarySelect = {
  grade: { select: { id: true, name: true } },
  id: true,
  employeeCode: true,
  displayName: true,
  canTakeBookings: true,
  archivedAt: true,
} as const;
const profileSelect = {
  ...summarySelect,
  phone: true,
  hiredOn: true,
  updatedAt: true,
  userId: true,
} as const;

function toProfile({
  hiredOn,
  updatedAt,
  userId,
  ...fields
}: Prisma.StaffGetPayload<{ select: typeof profileSelect }>) {
  return {
    ...fields,
    hiredOn: hiredOn?.toISOString().slice(0, 10) ?? null,
    revision: updatedAt.toISOString(),
    hasLogin: userId !== null,
  };
}

function staffConflict(message: string, code: string) {
  return new ConflictException({ message, code });
}

@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}

  async list({ archived, search, page }: ReturnType<typeof parseStaffQuery>) {
    const literal = search.replace(/[\\%_]/g, '\\$&');
    const contains = { contains: literal, mode: 'insensitive' as const };
    const rows = await this.prisma.client.staff
      .findMany({
        where: {
          archivedAt: archived ? { not: null } : null,
          ...(search && {
            OR: [{ displayName: contains }, { employeeCode: contains }],
          }),
        },
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
        select: summarySelect,
      })
      .catch(() => {
        throw new ServiceUnavailableException('Staff directory is unavailable');
      });
    return {
      items: rows.slice(0, pageSize),
      page,
      hasNext: rows.length > pageSize,
    };
  }

  async get(id: string) {
    const row = await this.prisma.client.staff
      .findUnique({
        where: { id },
        select: {
          ...profileSelect,
          user: {
            select: {
              email: true,
              role: true,
              disabledAt: true,
              updatedAt: true,
            },
          },
        },
      })
      .catch(() => {
        throw new ServiceUnavailableException('Staff profile is unavailable');
      });
    if (!row) throw new NotFoundException('Staff profile not found');
    const { user, ...profile } = row;
    return {
      ...toProfile(profile),
      account: user
        ? {
            email: user.email,
            role: user.role,
            enabled: user.disabledAt === null,
            revision: user.updatedAt.toISOString(),
          }
        : null,
    };
  }

  create(fields: StaffFields, actorUserId: string) {
    return this.prisma.client
      .$transaction(async (tx) => {
        const row = await tx.staff.create({
          data: fields,
          select: profileSelect,
        });
        await this.audit(tx, actorUserId, 'staff.created', row.id);
        return toProfile(row);
      })
      .catch((error: unknown) => this.handleWriteError(error));
  }

  update(
    id: string,
    fields: StaffFields,
    revision: string,
    actorUserId: string,
  ) {
    return this.change(id, revision, actorUserId, fields);
  }

  archive(id: string, revision: string, actorUserId: string) {
    return this.change(id, revision, actorUserId, null);
  }

  private change(
    id: string,
    revision: string,
    actorUserId: string,
    fields: StaffFields | null,
  ) {
    return this.prisma.client
      .$transaction(async (tx) => {
        const current = await tx.staff.findUnique({
          where: { id },
          select: profileSelect,
        });
        if (!current) throw new NotFoundException('Staff profile not found');
        if (current.archivedAt) {
          if (fields === null) return toProfile(current);
          throw staffConflict(
            'This staff profile has been archived',
            'staff_archived',
          );
        }

        const stale = () =>
          staffConflict('Reload this profile before saving', 'staff_stale');
        if (current.updatedAt.toISOString() !== revision) throw stale();
        const updatedAt = new Date(
          Math.max(Date.now(), current.updatedAt.getTime() + 1),
        );
        const updated = await tx.staff.updateMany({
          where: { id, archivedAt: null, updatedAt: current.updatedAt },
          data: { ...(fields ?? { archivedAt: updatedAt }), updatedAt },
        });
        if (updated.count !== 1) throw stale();

        const row = await tx.staff.findUniqueOrThrow({
          where: { id },
          select: profileSelect,
        });
        await this.audit(
          tx,
          actorUserId,
          fields ? 'staff.updated' : 'staff.archived',
          id,
        );
        return toProfile(row);
      })
      .catch((error: unknown) => this.handleWriteError(error));
  }

  private audit(
    tx: Prisma.TransactionClient,
    actorUserId: string,
    action: string,
    targetId: string,
  ) {
    return tx.auditEvent.create({
      data: { actorUserId, action, targetType: 'Staff', targetId },
    });
  }

  private handleWriteError(error: unknown): never {
    if (
      error instanceof ConflictException ||
      error instanceof NotFoundException
    )
      throw error;
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw staffConflict(
        'This employee code is already in use',
        'staff_code_taken',
      );
    }
    throw new ServiceUnavailableException('Could not save the staff profile');
  }
}
