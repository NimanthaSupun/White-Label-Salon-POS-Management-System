import { discountEntryEnabled } from './discount-entry';
import { CheckoutDiscountController } from './checkout-discount.controller';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { SalePostingService } from './sale-posting.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    CheckoutController,
    ...(discountEntryEnabled ? [CheckoutDiscountController] : []),
  ],
  providers: [CheckoutService, SalePostingService],
})
export class CheckoutModule {}
