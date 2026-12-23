import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import {
  checkoutId,
  readCustomer,
  readDraftCreate,
  readDraftList,
  readDraftRevision,
  readLineCreate,
  readLineUpdate,
  readPricePage,
  readSalePost,
} from './checkout.dto';
import { CheckoutService } from './checkout.service';
import { SalePostingService } from './sale-posting.service';

@Controller('sales')
@RequireCapability('checkout:draft')
export class CheckoutController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly posting: SalePostingService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: unknown) {
    const { page, status } = readDraftList(query);
    return this.checkout.list(page, status);
  }

  @Get('staff-options')
  @Header('Cache-Control', 'no-store')
  staff() {
    return this.checkout.staff();
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  get(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.checkout.get(
      checkoutId(id),
      authenticatedSession(request).user,
    );
  }

  @Get(':id/price-history')
  @RequireCapability('checkout:price-history')
  @Header('Cache-Control', 'no-store')
  priceHistory(@Param('id') id: string, @Query() query: unknown) {
    return this.checkout.priceHistory(checkoutId(id), readPricePage(query));
  }

  @Get(':id/receipt')
  @Header('Cache-Control', 'no-store')
  receipt(@Param('id') id: string) {
    return this.checkout.receipt(checkoutId(id));
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  create(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.checkout.create(
      readDraftCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Post('from-appointment/:appointmentId')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  fromAppointment(
    @Req() request: AuthRequest,
    @Param('appointmentId') id: string,
  ) {
    return this.checkout.fromAppointment(
      checkoutId(id),
      authenticatedSession(request).user.id,
    );
  }

  @Patch(':id/customer')
  @Header('Cache-Control', 'no-store')
  customer(@Param('id') id: string, @Body() body: unknown) {
    return this.checkout.changeCustomer(checkoutId(id), readCustomer(body));
  }

  @Post(':id/lines')
  @Header('Cache-Control', 'no-store')
  addLine(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.checkout.addLine(
      checkoutId(id),
      readLineCreate(body),
      authenticatedSession(request).user,
    );
  }

  @Patch(':id/lines/:lineId')
  @Header('Cache-Control', 'no-store')
  updateLine(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
  ) {
    return this.checkout.updateLine(
      checkoutId(id),
      checkoutId(lineId),
      readLineUpdate(body),
      authenticatedSession(request).user,
    );
  }

  @Post(':id/lines/:lineId/remove')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  removeLine(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
  ) {
    return this.checkout.removeLine(
      checkoutId(id),
      checkoutId(lineId),
      readDraftRevision(body),
      authenticatedSession(request).user,
    );
  }

  @Post(':id/post')
  @RequireCapability('checkout:post')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  postSale(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.posting.post(
      checkoutId(id),
      readSalePost(body),
      authenticatedSession(request).user,
    );
  }
}
