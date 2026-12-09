import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  private prisma?: PrismaClient;

  get client(): PrismaClient {
    if (!this.prisma) {
      const connectionString = process.env.DATABASE_URL;
      if (!connectionString) {
        throw new Error('DATABASE_URL is required');
      }

      const adapter = new PrismaPg({
        connectionString,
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
