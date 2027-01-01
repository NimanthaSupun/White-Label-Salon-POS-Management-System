import { PayrollController } from './payroll.controller';
import { StaffDebtsController } from './staff-debts.controller';
import { AttendanceController } from './attendance.controller';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { StaffController } from './staff.controller';
import { StaffAccountService } from './staff-account.service';
import { StaffAssignmentsService } from './staff-assignments.service';
import { StaffScheduleService } from './staff-schedule.service';
import { StaffService } from './staff.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    PayrollController,
    StaffController,
    AttendanceController,
    StaffDebtsController,
  ],
  providers: [
    StaffService,
    StaffAccountService,
    StaffAssignmentsService,
    StaffScheduleService,
  ],
})
export class StaffModule {}
