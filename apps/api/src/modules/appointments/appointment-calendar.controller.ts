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
import { parseBookingId } from './appointment-booking.dto';
import {
  AppointmentCalendarService,
  parseCalendarQuery,
} from './appointment-calendar.service';
import {
  AppointmentStatusService,
  parseStatusCommand,
} from './appointment-status.service';

@Controller()
export class AppointmentCalendarController {
  constructor(
    private readonly calendar: AppointmentCalendarService,
    private readonly statuses: AppointmentStatusService,
  ) {}

  @Get('appointments')
  @RequireCapability('appointments:read')
  @Header('Cache-Control', 'no-store')
  list(@Query() query: Record<string, unknown>) {
    return this.calendar.list(parseCalendarQuery(query, false));
  }

  @Get('me/appointments')
  @RequireCapability('appointments:read-own')
  @Header('Cache-Control', 'no-store')
  own(@Query() query: Record<string, unknown>, @Req() request: AuthRequest) {
    return this.calendar.list(
      parseCalendarQuery(query, true),
      authenticatedSession(request).user.id,
    );
  }

  @Post('appointments/:id/status')
  @RequireCapability('appointments:update-status')
  @Header('Cache-Control', 'no-store')
  @HttpCode(204)
  changeStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    return this.statuses.change(
      parseBookingId(id),
      parseStatusCommand(body),
      authenticatedSession(request).user,
    );
  }
}
