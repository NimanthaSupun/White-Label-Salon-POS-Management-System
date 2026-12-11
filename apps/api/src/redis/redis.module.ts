import { Module } from '@nestjs/common';
import { RedisHealthController } from './redis-health.controller';
import { RedisService } from './redis.service';

@Module({
  controllers: [RedisHealthController],
  providers: [RedisService],
  exports: [RedisService],
})
export class RedisModule {}
