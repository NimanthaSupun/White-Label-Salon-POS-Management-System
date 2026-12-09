import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseHealthController } from './database/database-health.controller';
import { PrismaModule } from './database/prisma.module';
import { SalonSettingsModule } from './modules/salon-settings/salon-settings.module';

@Module({
  imports: [PrismaModule, SalonSettingsModule],
  controllers: [AppController, DatabaseHealthController],
  providers: [AppService],
})
export class AppModule {}
