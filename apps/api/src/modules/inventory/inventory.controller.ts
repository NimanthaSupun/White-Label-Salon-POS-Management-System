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
import { GoodsReceiptsService } from './goods-receipts.service';
import {
  inventoryId,
  parseBatchList,
  parseLine,
  parseLowStockList,
  parseMovementList,
  parseReceiptCreate,
  parseReceiptHeader,
  parseReceiptList,
  parseReceiptRevision,
} from './inventory.dto';
import { StockService } from './stock.service';

@Controller()
@RequireCapability('inventory:read')
export class InventoryController {
  constructor(
    private readonly receipts: GoodsReceiptsService,
    private readonly stock: StockService,
  ) {}

  @Get('goods-receipts')
  @Header('Cache-Control', 'no-store')
  list(@Query() query: Record<string, unknown>) {
    return this.receipts.list(parseReceiptList(query));
  }

  @Get('goods-receipts/supplier-options')
  @RequireCapability('inventory:receive')
  @Header('Cache-Control', 'no-store')
  suppliers() {
    return this.receipts.suppliers();
  }

  @Get('goods-receipts/:id')
  @Header('Cache-Control', 'no-store')
  get(@Param('id') id: string) {
    return this.receipts.get(inventoryId(id));
  }

  @Post('goods-receipts')
  @RequireCapability('inventory:receive')
  @Header('Cache-Control', 'no-store')
  create(@Body() body: unknown, @Req() request: AuthRequest) {
    return this.receipts.create(
      parseReceiptCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Patch('goods-receipts/:id')
  @RequireCapability('inventory:receive')
  @Header('Cache-Control', 'no-store')
  update(@Param('id') id: string, @Body() body: unknown) {
    return this.receipts.updateHeader(
      inventoryId(id),
      parseReceiptHeader(body),
    );
  }

  @Post('goods-receipts/:id/lines')
  @RequireCapability('inventory:receive')
  @Header('Cache-Control', 'no-store')
  addLine(@Param('id') id: string, @Body() body: unknown) {
    return this.receipts.addLine(inventoryId(id), parseLine(body));
  }

  @Post('goods-receipts/:id/lines/:lineId/remove')
  @RequireCapability('inventory:receive')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  removeLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
  ) {
    return this.receipts.removeLine(
      inventoryId(id),
      inventoryId(lineId),
      parseReceiptRevision(body),
    );
  }

  @Post('goods-receipts/:id/post')
  @RequireCapability('inventory:receive')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  post(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    return this.receipts.post(
      inventoryId(id),
      parseReceiptRevision(body),
      authenticatedSession(request).user.id,
    );
  }

  @Get('stock/movements')
  @Header('Cache-Control', 'no-store')
  movements(@Query() query: Record<string, unknown>) {
    return this.stock.movements(parseMovementList(query));
  }

  @Get('stock/batches')
  @Header('Cache-Control', 'no-store')
  batches(@Query() query: Record<string, unknown>) {
    return this.stock.batches(parseBatchList(query));
  }
  @Get('stock/low-stock')
  @Header('Cache-Control', 'no-store')
  lowStock(@Query() query: Record<string, unknown>) {
    return this.stock.lowStock(parseLowStockList(query));
  }
}
