import { stockAudit } from './stock-audit';
import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  Post,
  Req,
  Body,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import {
  inventoryId,
  parseStockChange,
  parseTransfer,
  parseLowStockList,
} from './inventory.dto';
import { PrismaService } from '../../database/prisma.service';
import { recipeView, recordMaterial } from './recipes';
import { ValuationService } from './valuation.service';

@Controller('stock')
@RequireCapability('inventory:valuation')
export class ValuationController {
  constructor(
    private readonly stock: ValuationService,
    private readonly db: PrismaService,
  ) {}
  @Get('recipes')
  @Header('Cache-Control', 'no-store')
  recipes(@Query('saleId') saleId?: string) {
    return recipeView(
      this.db.client,
      saleId === undefined ? undefined : inventoryId(saleId),
    );
  }
  @Post('recipes')
  recipe(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.db.client.$transaction((tx) =>
      recordMaterial(tx, input, authenticatedSession(request).user.id, false),
    );
  }
  @Post('waste')
  waste(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.db.client.$transaction((tx) =>
      recordMaterial(tx, input, authenticatedSession(request).user.id, true),
    );
  }
  @Get('audit')
  @Header('Cache-Control', 'private, no-store')
  audit(@Query('month') month: unknown, @Query('page') page: unknown = '1') {
    return stockAudit(this.db, month, page);
  }
  @Post('internal-adjustments')
  internalAdjust(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.stock.post(
      parseStockChange(input, 'ADJUST'),
      authenticatedSession(request).user.id,
      true,
    );
  }
  @Get('valuation')
  @Header('Cache-Control', 'no-store')
  list(@Query() query: unknown) {
    return this.stock.list(parseLowStockList(query));
  }
  @Get('products/:id/count')
  @Header('Cache-Control', 'no-store')
  detail(@Param('id') id: string) {
    return this.stock.detail(inventoryId(id));
  }
  @Post('transfers')
  transfer(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.stock.transfer(
      parseTransfer(input),
      authenticatedSession(request).user.id,
    );
  }
  @Post('internal-counts')
  internalCount(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.stock.post(
      parseStockChange(input, 'COUNT'),
      authenticatedSession(request).user.id,
      true,
    );
  }
  @Post('counts')
  count(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.stock.post(
      parseStockChange(input, 'COUNT'),
      authenticatedSession(request).user.id,
    );
  }
  @Post('adjustments')
  adjust(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.stock.post(
      parseStockChange(input, 'ADJUST'),
      authenticatedSession(request).user.id,
    );
  }
  @Post('opening-valuations')
  opening(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.stock.post(
      parseStockChange(input, 'OPENING'),
      authenticatedSession(request).user.id,
    );
  }
}
