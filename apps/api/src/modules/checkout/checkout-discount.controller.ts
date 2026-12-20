import {
  Body,
  Controller,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { checkoutId, readDiscount } from './checkout.dto';
import { CheckoutService } from './checkout.service';

@Controller('sales')
@RequireCapability('checkout:discount')
export class CheckoutDiscountController {
  constructor(private readonly checkout: CheckoutService) {}

  @Patch(':id/lines/:lineId/discount')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  setLineDiscount(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() input: unknown,
  ) {
    return this.checkout.changeDiscount(
      checkoutId(id),
      checkoutId(lineId),
      readDiscount(input),
      authenticatedSession(request).user,
    );
  }

  @Post(':id/lines/:lineId/discount/remove')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  removeLineDiscount(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() input: unknown,
  ) {
    return this.checkout.changeDiscount(
      checkoutId(id),
      checkoutId(lineId),
      readDiscount(input, true),
      authenticatedSession(request).user,
    );
  }

  @Patch(':id/discount')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  setBillDiscount(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.checkout.changeDiscount(
      checkoutId(id),
      null,
      readDiscount(input),
      authenticatedSession(request).user,
    );
  }

  @Post(':id/discount/remove')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  removeBillDiscount(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.checkout.changeDiscount(
      checkoutId(id),
      null,
      readDiscount(input, true),
      authenticatedSession(request).user,
    );
  }
}
