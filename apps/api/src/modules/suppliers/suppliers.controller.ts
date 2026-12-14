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
  parseSupplierCreate,
  parseSupplierId,
  parseSupplierQuery,
  parseSupplierRevision,
  parseSupplierUpdate,
} from './supplier.dto';
import { SuppliersService } from './suppliers.service';

@Controller('suppliers')
@RequireCapability('suppliers:read')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: Record<string, unknown>) {
    return this.suppliers.list(parseSupplierQuery(query));
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  get(@Param('id') id: string) {
    return this.suppliers.get(parseSupplierId(id));
  }

  @Post()
  @RequireCapability('suppliers:manage')
  @Header('Cache-Control', 'no-store')
  create(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.suppliers.create(
      parseSupplierCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Patch(':id')
  @RequireCapability('suppliers:manage')
  @Header('Cache-Control', 'no-store')
  update(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Body() body: unknown,
  ) {
    const { fields, revision } = parseSupplierUpdate(body);
    return this.suppliers.change(
      parseSupplierId(id),
      revision,
      { fields },
      authenticatedSession(request).user.id,
    );
  }

  @Post(':id/archive')
  @RequireCapability('suppliers:manage')
  @Header('Cache-Control', 'no-store')
  archive(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Body() body: unknown,
  ) {
    return this.suppliers.change(
      parseSupplierId(id),
      parseSupplierRevision(body),
      { archived: true },
      authenticatedSession(request).user.id,
    );
  }

  @Post(':id/restore')
  @RequireCapability('suppliers:manage')
  @Header('Cache-Control', 'no-store')
  restore(
    @Param('id') id: string,
    @Req() request: AuthRequest,
    @Body() body: unknown,
  ) {
    return this.suppliers.change(
      parseSupplierId(id),
      parseSupplierRevision(body),
      { archived: false },
      authenticatedSession(request).user.id,
    );
  }
}
