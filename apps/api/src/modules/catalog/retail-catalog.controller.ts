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
  parseProductCategoryCreate,
  parseProductCategoryUpdate,
  parseProductCreate,
  parseProductUpdate,
} from './catalog.dto';
import { RetailCatalogService } from './retail-catalog.service';

@Controller('catalog')
@RequireCapability('catalog:read')
export class RetailCatalogController {
  constructor(private readonly retail: RetailCatalogService) {}

  @Get('product-categories')
  @Header('Cache-Control', 'no-store')
  listCategories(@Query() query: Record<string, unknown>) {
    return this.retail.listCategories(parseCatalogQuery(query));
  }

  @Get('products')
  @Header('Cache-Control', 'no-store')
  listProducts(@Query() query: Record<string, unknown>) {
    return this.retail.listProducts(parseCatalogQuery(query));
  }

  @Get('product-options')
  @Header('Cache-Control', 'no-store')
  @RequireCapability('catalog:manage')
  productOptions() {
    return this.retail.productOptions();
  }

  @Get('product-categories/:id')
  @Header('Cache-Control', 'no-store')
  getCategory(@Param('id') id: string) {
    return this.retail.getCategory(parseCatalogId(id));
  }

  @Get('products/:id')
  @Header('Cache-Control', 'no-store')
  getProduct(@Param('id') id: string) {
    return this.retail.getProduct(parseCatalogId(id));
  }

  @Post('product-categories')
  @Header('Cache-Control', 'no-store')
  @RequireCapability('catalog:manage')
  createCategory(@Body() body: unknown, @Req() request: AuthRequest) {
    return this.retail.saveCategory(
      parseProductCategoryCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Patch('product-categories/:id')
  @Header('Cache-Control', 'no-store')
  @RequireCapability('catalog:manage')
  updateCategory(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    const { fields, revision } = parseProductCategoryUpdate(body);
    return this.retail.saveCategory(
      fields,
      authenticatedSession(request).user.id,
      { id: parseCatalogId(id), revision },
    );
  }

  @Post('products')
  @Header('Cache-Control', 'no-store')
  @RequireCapability('catalog:manage')
  createProduct(@Body() body: unknown, @Req() request: AuthRequest) {
    return this.retail.saveProduct(
      parseProductCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Patch('products/:id')
  @Header('Cache-Control', 'no-store')
  @RequireCapability('catalog:manage')
  updateProduct(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    const { fields, revision } = parseProductUpdate(body);
    return this.retail.saveProduct(
      fields,
      authenticatedSession(request).user.id,
      { id: parseCatalogId(id), revision },
    );
  }
}
