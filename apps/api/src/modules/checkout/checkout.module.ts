import { RewardsController } from './rewards';
import { PackagesController } from './packages';
import { AdvancesController } from './advances';
import { ReversalController } from './reversal.controller';
import { ReversalService } from './reversal.service';
import { TaxController } from './tax.controller';
import { discountEntryEnabled } from './discount-entry';
import { CheckoutDiscountController } from './checkout-discount.controller';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { CheckoutController } from './checkout.controller';
import { DocumentLinksController } from './document-links.controller';
import { CheckoutService } from './checkout.service';
import { SalePostingService } from './sale-posting.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    AdvancesController,
    PackagesController,
    RewardsController,
    TaxController,
    ReversalController,
    CheckoutController,
    DocumentLinksController,
    ...(discountEntryEnabled ? [CheckoutDiscountController] : []),
  ],
  providers: [ReversalService, CheckoutService, SalePostingService],
})
export class CheckoutModule {}
