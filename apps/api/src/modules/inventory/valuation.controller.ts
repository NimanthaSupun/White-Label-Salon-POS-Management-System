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
  parseLowStockList,
} from './inventory.dto';
import { ValuationService } from './valuation.service';

@Controller('stock')
@RequireCapability('inventory:valuation')
export class ValuationController {
  constructor(private readonly stock: ValuationService) {}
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
