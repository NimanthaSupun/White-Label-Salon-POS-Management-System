import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { RedisModule } from '../../redis/redis.module';
import { BusinessHoursController } from './business-hours.controller';
import { BusinessHoursService } from './business-hours.service';
import {
  AdminSalonSettingsController,
  SalonSettingsController,
} from './salon-settings.controller';
import { SalonSettingsService } from './salon-settings.service';

@Module({
  imports: [PrismaModule, RedisModule],
  controllers: [
    SalonSettingsController,
    AdminSalonSettingsController,
    BusinessHoursController,
  ],
  providers: [SalonSettingsService, BusinessHoursService],
})
export class SalonSettingsModule {}
