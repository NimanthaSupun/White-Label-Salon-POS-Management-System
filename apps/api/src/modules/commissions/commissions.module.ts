import { GradesController } from './grades.controller';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { CommissionsController } from './commissions.controller';
import { CommissionsService } from './commissions.service';

@Module({
  imports: [PrismaModule],
  controllers: [CommissionsController, GradesController],
  providers: [CommissionsService],
})
export class CommissionsModule {}
