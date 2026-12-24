import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import {
  FinanceController,
  PersonalDashboardController,
} from './finance.controller';
import { FinanceService } from './finance.service';
@Module({
  imports: [PrismaModule],
  controllers: [FinanceController, PersonalDashboardController],
  providers: [FinanceService],
})
export class FinanceModule {}
