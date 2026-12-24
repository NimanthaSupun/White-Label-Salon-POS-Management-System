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
  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  dashboard(@Query() query: Record<string, unknown>) {
    return this.finance.dashboard(query);
  }
  constructor(private readonly finance: FinanceService) {}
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
