import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Req,
  Header,
  UseInterceptors,
  UploadedFile,
  StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import * as dto from './finance.dto';
import { FinanceService } from './finance.service';
import { maxReceipt, receiptImage } from './receipt';
const actor = (request: AuthRequest) => authenticatedSession(request).user.id;
@Controller()
@RequireCapability('finance:manage')
export class FinanceController {
  @Get('suppliers/:id/payables')
  @Header('Cache-Control', 'private, no-store')
  statement(@Param('id') id: string, @Query('page') page: unknown) {
    return this.finance.statement(dto.id(id), dto.pageNumber(page));
  }
  @Post('suppliers/:id/payables/payments')
  split(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.finance.splitPayment(actor(req), dto.id(id), body);
  }
  @Post('suppliers/:id/payables/payments/:groupId/reverse')
  reverseSplit(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('groupId') groupId: string,
    @Body() body: unknown,
  ) {
    return this.finance.reverseSplit(
      actor(req),
      dto.id(id),
      dto.id(groupId),
      body,
    );
  }
  @Post('suppliers/:id/payables')
  approveInvoice(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.finance.approveInvoice(actor(req), dto.id(id), body);
  }
  @Post('suppliers/:id/payables/:invoiceId/settlements')
  settleInvoice(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('invoiceId') invoiceId: string,
    @Body() body: unknown,
  ) {
    return this.finance.settleInvoice(
      actor(req),
      dto.id(id),
      dto.id(invoiceId),
      body,
    );
  }
  @Post('reports/profit/export')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async exportProfit(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    const { file, type, name } = await this.finance.exportProfit(
      actor(req),
      query,
    );
    return new StreamableFile(file, {
      type,
      disposition: 'attachment; filename="' + name + '"',
      length: file.length,
    });
  }
  @Get('reports/profit')
  @Header('Cache-Control', 'private, no-store')
  profit(@Query() query: Record<string, unknown>) {
    return this.finance.profit(query);
  }
  @Post('reports/sales/export')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async exportSales(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    const { file, type, name } = await this.finance.exportSales(
      actor(req),
      query,
    );
    return new StreamableFile(file, {
      type,
      disposition: 'attachment; filename="' + name + '"',
      length: file.length,
    });
  }
  @Get('reports/sales')
  @Header('Cache-Control', 'private, no-store')
  salesReport(@Query() query: Record<string, unknown>) {
    return this.finance.salesReport(query);
  }
  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  dashboard(@Query() query: Record<string, unknown>) {
    return this.finance.dashboard(query);
  }
  constructor(private readonly finance: FinanceService) {}
  @Get('expense-entry')
  @Header('Cache-Control', 'private, no-store')
  entryAccounts() {
    return this.finance.entryAccounts();
  }
  @Post('expense-entry/:id')
  permission(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.finance.permission(actor(req), dto.id(id), input);
  }
  @Get('me/expenses')
  @RequireCapability('expenses:submit')
  @Header('Cache-Control', 'private, no-store')
  mine(@Req() req: AuthRequest, @Query('page') page?: string) {
    return this.finance.mine(actor(req), dto.pageNumber(page));
  }
  @Post('me/expenses')
  @RequireCapability('expenses:submit')
  @UseInterceptors(
    FileInterceptor('receipt', {
      limits: {
        fileSize: maxReceipt + 1,
        files: 1,
        fields: 7,
        fieldSize: 1024,
        parts: 9,
      },
    }),
  )
  async submit(
    @Req() req: AuthRequest,
    @Body() data: unknown,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    return this.finance.submit(
      actor(req),
      dto.expense(data, false),
      file ? await receiptImage(file) : undefined,
    );
  }
  @Post('expenses/:id/reject')
  reject(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.finance.reject(actor(req), dto.id(id), input);
  }
  @Get('expense-categories')
  @Header('Cache-Control', 'no-store')
  categories() {
    return this.finance.categories();
  }
  @Post('expense-categories')
  createCategory(@Req() req: AuthRequest, @Body() data: unknown) {
    return this.finance.saveCategory(actor(req), dto.category(data, false));
  }
  @Patch('expense-categories/:id')
  updateCategory(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() data: unknown,
  ) {
    return this.finance.saveCategory(
      actor(req),
      dto.category(data, true),
      dto.id(id),
    );
  }
  @Get('expenses')
  @Header('Cache-Control', 'no-store')
  expenses(@Query() query: unknown) {
    return this.finance.list(dto.list(query));
  }
  @Post('expenses')
  create(@Req() req: AuthRequest, @Body() data: unknown) {
    return this.finance.saveExpense(actor(req), dto.expense(data, false));
  }
  @Get('expenses/:id')
  @Header('Cache-Control', 'no-store')
  detail(@Param('id') id: string) {
    return this.finance.detail(dto.id(id));
  }
  @Patch('expenses/:id')
  edit(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() data: unknown,
  ) {
    return this.finance.saveExpense(
      actor(req),
      dto.expense(data, true),
      dto.id(id),
    );
  }
  @Post('expenses/:id/post')
  post(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() data: unknown,
  ) {
    return this.finance.decide(
      actor(req),
      dto.id(id),
      dto.decision(data, false),
    );
  }
  @Post('expenses/:id/reverse')
  reverse(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() data: unknown,
  ) {
    return this.finance.decide(
      actor(req),
      dto.id(id),
      dto.decision(data, true),
    );
  }
  @Post('expenses/:id/receipt')
  @UseInterceptors(
    FileInterceptor('receipt', {
      limits: {
        fileSize: maxReceipt + 1,
        files: 1,
        fields: 2,
        fieldSize: 128,
        parts: 4,
      },
    }),
  )
  async upload(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() data: unknown,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    return this.finance.attach(
      actor(req),
      dto.id(id),
      dto.attachment(data),
      await receiptImage(file),
    );
  }
  @Get('expenses/:id/receipt')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async receipt(@Param('id') id: string) {
    return new StreamableFile(await this.finance.receipt(dto.id(id)), {
      type: 'image/jpeg',
    });
  }
  @Get('reconciliation/daily')
  @Header('Cache-Control', 'no-store')
  daily(@Query() query: unknown) {
    return this.finance.daily(dto.daily(query));
  }
  @Get('cash-sessions')
  @Header('Cache-Control', 'no-store')
  sessions(@Query('page') page: unknown) {
    return this.finance.sessions(dto.pageNumber(page));
  }
  @Get('cash-sessions/:id')
  @Header('Cache-Control', 'no-store')
  session(@Param('id') id: string) {
    return this.finance.session(dto.id(id));
  }
  @Post('cash-sessions')
  open(@Req() req: AuthRequest, @Body() data: unknown) {
    return this.finance.open(actor(req), dto.openDrawer(data));
  }
  @Post('cash-sessions/:id/movements')
  move(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() data: unknown,
  ) {
    return this.finance.move(actor(req), dto.id(id), dto.movement(data));
  }
  @Post('cash-sessions/:id/close')
  close(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() data: unknown,
  ) {
    return this.finance.close(actor(req), dto.id(id), dto.closeDrawer(data));
  }
}
@Controller('me/dashboard')
@RequireCapability('commissions:own')
export class PersonalDashboardController {
  constructor(private readonly finance: FinanceService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  summary(@Req() request: AuthRequest) {
    return this.finance.personal(actor(request));
  }
}
