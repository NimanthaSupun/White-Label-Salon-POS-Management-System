import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { validateEnvironment } from './config/environment';
import { DatabaseHealthController } from './database/database-health.controller';
import { PrismaModule } from './database/prisma.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CustomersModule } from './modules/customers/customers.module';
import { SalonSettingsModule } from './modules/salon-settings/salon-settings.module';
import { StaffModule } from './modules/staff/staff.module';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      skipProcessEnv: true,
      validate: validateEnvironment,
    }),
    PrismaModule,
    RedisModule,
    AuthModule,
    SalonSettingsModule,
    StaffModule,
    CustomersModule,
    CatalogModule,
  ],
  controllers: [AppController, DatabaseHealthController],
  providers: [AppService],
})
export class AppModule {}
