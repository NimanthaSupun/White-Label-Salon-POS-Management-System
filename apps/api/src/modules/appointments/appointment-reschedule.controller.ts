import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { AppointmentAvailabilityService } from './appointment-availability.service';
import { parseBookingId } from './appointment-booking.dto';
import {
  parseRescheduleCommand,
  parseRescheduleDate,
} from './appointment-reschedule.dto';
import { AppointmentRescheduleService } from './appointment-reschedule.service';

@Controller('appointments/:id/reschedule')
@RequireCapability('appointments:reschedule')
export class AppointmentRescheduleController {
  constructor(
    private readonly availability: AppointmentAvailabilityService,
    private readonly rescheduling: AppointmentRescheduleService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  availabilityForMove(
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.availability.find(parseRescheduleDate(query), {
      appointmentId: parseBookingId(id),
    });
  }

  @Post()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  move(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    return this.rescheduling.move(
      parseBookingId(id),
      parseRescheduleCommand(body),
      authenticatedSession(request).user.id,
    );
  }
}
