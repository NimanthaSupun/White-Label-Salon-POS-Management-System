import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { ApiEnvironment } from '../config/environment';
import { PrismaClient } from '../generated/prisma/client';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  private prisma?: PrismaClient;

  constructor(private readonly config: ConfigService<ApiEnvironment, true>) {}

  get client(): PrismaClient {
    if (!this.prisma) {
      const adapter = new PrismaPg({
        connectionString: this.config.get('DATABASE_URL', { infer: true }),
        connectionTimeoutMillis: 3000,
        statement_timeout: 3000,
      });
      this.prisma = new PrismaClient({ adapter });
    }

    return this.prisma;
  }

  async onModuleDestroy() {
    await this.prisma?.$disconnect();
  }
}
