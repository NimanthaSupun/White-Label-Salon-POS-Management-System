import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from '../database/prisma.module';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { normalizeEmail } from './credentials';

@Module({
  imports: [
    PrismaModule,
    ThrottlerModule.forRoot([
      {
        name: 'installation',
        ttl: 60_000,
        limit: 120,
        getTracker: () => 'salon',
      },
      { name: 'source', ttl: 60_000, limit: 30 },
      {
        name: 'account',
        ttl: 10 * 60_000,
        limit: 10,
        getTracker: (request: { body?: { email?: unknown } }) =>
          normalizeEmail(request.body?.email) ?? 'invalid-email',
      },
    ]),
  ],
  controllers: [AuthController],
  providers: [AuthService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AuthModule {}
