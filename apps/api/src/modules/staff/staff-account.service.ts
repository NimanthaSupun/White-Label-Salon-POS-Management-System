import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { hashPassword, verifyPassword } from '../../auth/credentials';
import { PrismaService } from '../../database/prisma.service';
import { Prisma, SalonRole } from '../../generated/prisma/client';
import type {
  parseStaffAccount,
  parseStaffAccountAccess,
  parseStaffPasswordReset,
} from './staff.dto';

type AccountAuditAction =
  | 'staff.account_suspended'
  | 'staff.account_reactivated'
  | 'staff.account_password_reset';

@Injectable()
export class StaffAccountService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    staffId: string,
    { email, role, password, revision }: ReturnType<typeof parseStaffAccount>,
    actorUserId: string,
  ): Promise<void> {
    try {
      const passwordHash = await hashPassword(password);
      await this.prisma.client.$transaction(async (tx) => {
        // Serialize provisioning with other writes to the profile.
        await tx.$queryRaw`SELECT id FROM staff WHERE id = ${staffId}::uuid FOR UPDATE`;
        const profile = await tx.staff.findUnique({
          where: { id: staffId },
          select: { userId: true, archivedAt: true, updatedAt: true },
        });
        if (!profile) throw new NotFoundException('Staff profile not found');
        if (profile.archivedAt) {
          throw new ConflictException({
            code: 'staff_archived',
            message: 'This staff profile has been archived',
          });
        }
        if (profile.userId) {
          throw new ConflictException({
            code: 'staff_account_exists',
            message: 'This profile already has a sign-in account',
          });
        }
        if (profile.updatedAt.toISOString() !== revision) {
          throw new ConflictException({
            code: 'staff_stale',
            message: 'Reload this profile before creating an account',
          });
        }

        const user = await tx.user.create({
          data: { email, role, passwordHash },
          select: { id: true },
        });
        await tx.staff.update({
          where: { id: staffId },
          data: {
            userId: user.id,
            updatedAt: new Date(
              Math.max(Date.now(), profile.updatedAt.getTime() + 1),
            ),
          },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'staff.account_created',
            targetType: 'User',
            targetId: user.id,
            changes: { staffId, role },
          },
        });
      });
    } catch (error) {
      if (
        error instanceof ConflictException ||
        error instanceof NotFoundException
      )
        throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: 'staff_account_email_taken',
          message: 'An account already uses this email',
        });
      }
      throw new ServiceUnavailableException(
        'Could not create the sign-in account',
      );
    }
  }

  async setAccess(
    staffId: string,
    { enabled, revision }: ReturnType<typeof parseStaffAccountAccess>,
    actorUserId: string,
  ): Promise<void> {
    try {
      await this.prisma.client.$transaction(async (tx) => {
        const account = await this.lockManagedAccount(tx, staffId, actorUserId);
        if ((account.disabledAt === null) === enabled) return;

        const updatedAt = this.nextAccountRevision(account.updatedAt, revision);
        await tx.user.update({
          where: { id: account.id },
          data: { disabledAt: enabled ? null : updatedAt, updatedAt },
          select: { id: true },
        });
        // Clear sessions left by older suspension methods before restoring access.
        await this.revokeSessionsAndAudit(tx, {
          userId: account.id,
          actorUserId,
          staffId,
          updatedAt,
          action: enabled
            ? 'staff.account_reactivated'
            : 'staff.account_suspended',
        });
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Could not change staff sign-in access',
      );
    }
  }

  async resetPassword(
    staffId: string,
    { password, revision }: ReturnType<typeof parseStaffPasswordReset>,
    actorUserId: string,
  ): Promise<void> {
    try {
      const passwordHash = await hashPassword(password);
      await this.prisma.client.$transaction(async (tx) => {
        const account = await this.lockManagedAccount(tx, staffId, actorUserId);
        const updatedAt = this.nextAccountRevision(account.updatedAt, revision);
        const current = await tx.user.findUniqueOrThrow({
          where: { id: account.id },
          select: { passwordHash: true },
        });
        if (await verifyPassword(password, current.passwordHash)) {
          throw new BadRequestException({
            code: 'staff_password_reuse',
            message: 'Choose a password different from the current one',
          });
        }
        await tx.user.update({
          where: { id: account.id },
          data: { passwordHash, updatedAt },
          select: { id: true },
        });
        await this.revokeSessionsAndAudit(tx, {
          userId: account.id,
          actorUserId,
          staffId,
          updatedAt,
          action: 'staff.account_password_reset',
        });
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Could not reset the staff password',
      );
    }
  }

  private async lockManagedAccount(
    tx: Prisma.TransactionClient,
    staffId: string,
    actorUserId: string,
  ) {
    await tx.$queryRaw`SELECT id FROM staff WHERE id = ${staffId}::uuid FOR UPDATE`;
    const profile = await tx.staff.findUnique({
      where: { id: staffId },
      select: { userId: true },
    });
    if (!profile?.userId)
      throw new NotFoundException('Staff sign-in account not found');

    // Login takes the same lock before issuing a session.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${profile.userId}::uuid FOR UPDATE`;
    const account = await tx.user.findUnique({
      where: { id: profile.userId },
      select: { id: true, role: true, disabledAt: true, updatedAt: true },
    });
    if (!account)
      throw new NotFoundException('Staff sign-in account not found');
    if (account.role === SalonRole.OWNER || account.id === actorUserId)
      throw new ForbiddenException(
        'Owner sign-in access is managed separately',
      );
    return account;
  }

  private nextAccountRevision(updatedAt: Date, revision: string) {
    if (updatedAt.toISOString() !== revision) {
      throw new ConflictException({
        code: 'staff_account_stale',
        message: 'Reload the profile to review the current sign-in account',
      });
    }
    return new Date(Math.max(Date.now(), updatedAt.getTime() + 1));
  }

  private async revokeSessionsAndAudit(
    tx: Prisma.TransactionClient,
    {
      userId,
      actorUserId,
      staffId,
      updatedAt,
      action,
    }: {
      userId: string;
      actorUserId: string;
      staffId: string;
      updatedAt: Date;
      action: AccountAuditAction;
    },
  ) {
    const revokedSessions = await tx.$executeRaw`
      UPDATE "sessions"
      SET "revokedAt" = GREATEST("createdAt", ${updatedAt}::timestamptz)
      WHERE "userId" = ${userId}::uuid AND "revokedAt" IS NULL
    `;
    await tx.auditEvent.create({
      data: {
        actorUserId,
        action,
        targetType: 'User',
        targetId: userId,
        changes: { staffId, revokedSessions },
      },
    });
  }
}
