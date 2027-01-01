import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import {
  parseCare,
  carePage,
  parseCustomerArchive,
  parseCustomerCreate,
  parseCustomerId,
  parseCustomerQuery,
  parseHistoryQuery,
  parseCustomerUpdate,
} from './customer.dto';
import { CustomersService } from './customers.service';

@Controller('customers')
@RequireCapability('customers:manage')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: Record<string, unknown>) {
    return this.customers.list(parseCustomerQuery(query));
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  create(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.customers.create(
      parseCustomerCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Get(':id/care')
  @RequireCapability('customers:care')
  @Header('Cache-Control', 'no-store')
  care(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.customers.care(
      parseCustomerId(id),
      authenticatedSession(request).user.id,
      carePage(query),
    );
  }

  @Post(':id/care')
  @RequireCapability('customers:care')
  @Header('Cache-Control', 'no-store')
  saveCare(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Body() body: unknown,
  ) {
    return this.customers.saveCare(
      parseCustomerId(id),
      authenticatedSession(request).user.id,
      parseCare(body),
    );
  }

  @Get(':id/history')
  @Header('Cache-Control', 'no-store')
  history(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.customers.history(
      parseCustomerId(id),
      parseHistoryQuery(query),
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  get(@Param('id') id: string) {
    return this.customers.get(parseCustomerId(id));
  }

  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  update(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Body() body: unknown,
  ) {
    const { fields, revision } = parseCustomerUpdate(body);
    return this.customers.change(
      parseCustomerId(id),
      revision,
      authenticatedSession(request).user.id,
      fields,
    );
  }

  @Post(':id/archive')
  @RequireCapability('customers:archive')
  @Header('Cache-Control', 'no-store')
  archive(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Body() body: unknown,
  ) {
    return this.customers.change(
      parseCustomerId(id),
      parseCustomerArchive(body),
      authenticatedSession(request).user.id,
      null,
    );
  }
}
