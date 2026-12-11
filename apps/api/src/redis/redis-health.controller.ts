import {
  Controller,
  Get,
  Header,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Public } from '../auth/access';
import { RedisService } from './redis.service';

@Controller('health/redis')
export class RedisHealthController {
  constructor(private readonly redis: RedisService) {}

  @Get()
  @Public()
  @Header('Cache-Control', 'no-store')
  async getHealth() {
    if (!this.redis.enabled) {
      return {
        status: 'ok',
        redis: 'disabled',
        timestamp: new Date().toISOString(),
      };
    }

    const connected = await this.redis.ping().catch(() => false);
    if (!connected) {
      throw new ServiceUnavailableException('Redis is unavailable');
    }

    return {
      status: 'ok',
      redis: 'connected',
      timestamp: new Date().toISOString(),
    };
  }
}
