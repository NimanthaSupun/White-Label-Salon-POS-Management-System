import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/access';
import { PrismaService } from './prisma.service';

@Controller('health/database')
export class DatabaseHealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Public()
  async getHealth() {
    try {
      await this.prisma.client.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('Database is unavailable');
    }

    return {
      status: 'ok',
      database: 'connected',
      timestamp: new Date().toISOString(),
    };
  }
}
