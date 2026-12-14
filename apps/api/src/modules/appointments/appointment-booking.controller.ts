import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import {
  parseAppointmentBooking,
  parseBookingId,
} from './appointment-booking.dto';
import { AppointmentBookingService } from './appointment-booking.service';

@Controller('appointments')
@RequireCapability('appointments:create')
export class AppointmentBookingController {
  constructor(private readonly booking: AppointmentBookingService) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  create(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.booking.create(
      parseAppointmentBooking(body),
      authenticatedSession(request).user.id,
    );
  }

  @Get('requests/:requestId')
  @Header('Cache-Control', 'no-store')
  readRequest(
    @Req() request: AuthRequest,
    @Param('requestId') requestId: string,
  ) {
    return this.booking.readRequest(
      parseBookingId(requestId),
      authenticatedSession(request).user.id,
    );
  }

  @Get(':id')
  @RequireCapability('appointments:read')
  @Header('Cache-Control', 'no-store')
  read(@Param('id') id: string) {
    return this.booking.read(parseBookingId(id));
  }
}
