import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { RetailCatalogController } from './retail-catalog.controller';
import { RetailCatalogService } from './retail-catalog.service';

@Module({
  imports: [PrismaModule],
  controllers: [CatalogController, RetailCatalogController],
  providers: [CatalogService, RetailCatalogService],
})
export class CatalogModule {}
