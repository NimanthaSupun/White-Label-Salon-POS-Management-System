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
  parseCatalogId,
  parseCatalogQuery,
  parseCategoryCreate,
  parseCategoryUpdate,
  parseServiceCreate,
  parseServiceUpdate,
} from './catalog.dto';
import { CatalogService } from './catalog.service';

@Controller('catalog')
@RequireCapability('catalog:read')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('categories')
  @Header('Cache-Control', 'no-store')
  listCategories(@Query() query: Record<string, unknown>) {
    return this.catalog.listCategories(parseCatalogQuery(query));
  }

  @Get('services')
  @Header('Cache-Control', 'no-store')
  listServices(@Query() query: Record<string, unknown>) {
    return this.catalog.listServices(parseCatalogQuery(query));
  }

  @Get('service-options')
  @RequireCapability('catalog:manage')
  @Header('Cache-Control', 'no-store')
  serviceOptions() {
    return this.catalog.serviceOptions();
  }

  @Get('categories/:id')
  @Header('Cache-Control', 'no-store')
  getCategory(@Param('id') id: string) {
    return this.catalog.getCategory(parseCatalogId(id));
  }

  @Get('services/:id')
  @Header('Cache-Control', 'no-store')
  getService(@Param('id') id: string) {
    return this.catalog.getService(parseCatalogId(id));
  }

  @Post('categories')
  @RequireCapability('catalog:manage')
  @Header('Cache-Control', 'no-store')
  createCategory(@Body() body: unknown, @Req() request: AuthRequest) {
    return this.catalog.saveCategory(
      parseCategoryCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Patch('categories/:id')
  @RequireCapability('catalog:manage')
  @Header('Cache-Control', 'no-store')
  updateCategory(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    const { fields, revision } = parseCategoryUpdate(body);
    return this.catalog.saveCategory(
      fields,
      authenticatedSession(request).user.id,
      { id: parseCatalogId(id), revision },
    );
  }

  @Post('services')
  @RequireCapability('catalog:manage')
  @Header('Cache-Control', 'no-store')
  createService(@Body() body: unknown, @Req() request: AuthRequest) {
    return this.catalog.saveService(
      parseServiceCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Patch('services/:id')
  @RequireCapability('catalog:manage')
  @Header('Cache-Control', 'no-store')
  updateService(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    const { fields, revision } = parseServiceUpdate(body);
    return this.catalog.saveService(
      fields,
      authenticatedSession(request).user.id,
      { id: parseCatalogId(id), revision },
    );
  }
}
