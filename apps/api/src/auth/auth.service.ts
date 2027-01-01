import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { Prisma, SalonRole } from '../generated/prisma/client';
import {
  hashPassword,
  isNewPassword,
  normalizeEmail,
  verifyPassword,
} from './credentials';
import {
  newSessionToken,
  sessionHash,
  sessionLifetimeMs,
} from './session-token';

const publicUser = { id: true, email: true, role: true } as const;
export type AuthUser = Prisma.UserGetPayload<{ select: typeof publicUser }>;

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async bootstrapOwner(emailInput: unknown, password: string): Promise<void> {
    const email = normalizeEmail(emailInput);
    if (!email) throw new BadRequestException('Enter a valid owner email');
    if (!isNewPassword(password)) {
      throw new BadRequestException(
        'The owner password must have at least 15 characters and fit within 1024 bytes',
      );
    }

    const passwordHash = await hashPassword(password);
    try {
      await this.prisma.client.$transaction(async (tx) => {
        // Serialize first-owner creation within this salon database.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(41724, 1)::text`;
        if (
          await tx.user.findFirst({
            where: { role: SalonRole.OWNER },
            select: { id: true },
          })
        ) {
          throw new ConflictException('An owner account already exists');
        }

        const owner = await tx.user.create({
          data: { email, passwordHash, role: SalonRole.OWNER },
          select: { id: true },
        });
        await tx.auditEvent.create({
          data: {
            systemSource: 'owner-bootstrap',
            action: 'auth.owner_created',
            targetType: 'User',
            targetId: owner.id,
          },
        });
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('An account already uses that email');
      }
      throw new ServiceUnavailableException(
        'Could not create the owner account',
      );
    }
  }

  async login(email: string, password: string, previousToken: string | null) {
    try {
      const user = await this.prisma.client.user.findUnique({
        where: { email },
        select: { ...publicUser, passwordHash: true, disabledAt: true },
      });
      const valid = await verifyPassword(password, user?.passwordHash);
      if (!user || user.disabledAt || !valid) throw this.invalidCredentials();

      const token = newSessionToken();
      const expiresAt = new Date(Date.now() + sessionLifetimeMs);
      const currentUser = await this.prisma.client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${user.id}::uuid FOR UPDATE`;
        const current = await tx.user.findFirst({
          where: {
            id: user.id,
            passwordHash: user.passwordHash,
            disabledAt: null,
          },
          select: publicUser,
        });
        if (!current) throw this.invalidCredentials();

        if (previousToken) {
          await tx.session.updateMany({
            where: { tokenHash: sessionHash(previousToken), revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }

        const session = await tx.session.create({
          data: {
            userId: current.id,
            tokenHash: sessionHash(token),
            expiresAt,
          },
          select: { id: true },
        });
        await tx.auditEvent.create({
          data: {
            actorUserId: current.id,
            action: 'auth.login',
            targetType: 'Session',
            targetId: session.id,
          },
        });
        return current;
      });
      return { user: currentUser, token, expiresAt };
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new ServiceUnavailableException('Authentication is unavailable');
    }
  }

  async findActiveSession(token: string) {
    try {
      const session = await this.prisma.client.session.findFirst({
        where: {
          tokenHash: sessionHash(token),
          revokedAt: null,
          user: { disabledAt: null },
        },
        select: {
          id: true,
          expiresAt: true,
          user: { select: { ...publicUser, expenseEntry: true } },
        },
      });
      // Compare the decoded timestamp as an instant. The adapter's Date
      // predicate can compare in the PostgreSQL connection's local timezone.
      return session && session.expiresAt.getTime() > Date.now()
        ? session
        : null;
    } catch {
      throw new ServiceUnavailableException('Authentication is unavailable');
    }
  }

  async logout(sessionId: string, userId: string) {
    try {
      await this.prisma.client.$transaction(async (tx) => {
        const { count } = await tx.session.updateMany({
          where: { id: sessionId, userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (count === 1) {
          await tx.auditEvent.create({
            data: {
              actorUserId: userId,
              action: 'auth.logout',
              targetType: 'Session',
              targetId: sessionId,
            },
          });
        }
      });
    } catch {
      throw new ServiceUnavailableException('Authentication is unavailable');
    }
  }

  private invalidCredentials(): UnauthorizedException {
    return new UnauthorizedException('Invalid email or password');
  }
}
