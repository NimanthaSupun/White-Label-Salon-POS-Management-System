import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { RedisModule } from '../../redis/redis.module';
import {
  AdminSalonSettingsController,
  SalonSettingsController,
} from './salon-settings.controller';
import { SalonSettingsService } from './salon-settings.service';

@Module({
  imports: [PrismaModule, RedisModule],
  controllers: [SalonSettingsController, AdminSalonSettingsController],
  providers: [SalonSettingsService],
})
export class SalonSettingsModule {}
