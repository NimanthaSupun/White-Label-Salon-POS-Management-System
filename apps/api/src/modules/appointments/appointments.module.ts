import { MessagingController } from '../messaging/messaging.controller';
import { BookingDispatcher } from '../messaging/dispatch';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { AppointmentAvailabilityController } from './appointment-availability.controller';
import { AppointmentAvailabilityService } from './appointment-availability.service';
import { AppointmentBookingController } from './appointment-booking.controller';
import { AppointmentBookingService } from './appointment-booking.service';
import { AppointmentCalendarController } from './appointment-calendar.controller';
import { AppointmentCalendarService } from './appointment-calendar.service';
import { AppointmentStatusService } from './appointment-status.service';
import { AppointmentRescheduleController } from './appointment-reschedule.controller';
import { AppointmentRescheduleService } from './appointment-reschedule.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    MessagingController,
    AppointmentAvailabilityController,
    AppointmentBookingController,
    AppointmentCalendarController,
    AppointmentRescheduleController,
  ],
  providers: [
    BookingDispatcher,
    AppointmentAvailabilityService,
    AppointmentBookingService,
    AppointmentCalendarService,
    AppointmentStatusService,
    AppointmentRescheduleService,
  ],
})
export class AppointmentsModule {}
