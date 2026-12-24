import { ValuationService } from './valuation.service';
import { ValuationController } from './valuation.controller';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { GoodsReceiptsService } from './goods-receipts.service';
import { InventoryController } from './inventory.controller';
import { StockService } from './stock.service';

@Module({
  imports: [PrismaModule],
  controllers: [ValuationController, InventoryController],
  providers: [ValuationService, GoodsReceiptsService, StockService],
})
export class InventoryModule {}
