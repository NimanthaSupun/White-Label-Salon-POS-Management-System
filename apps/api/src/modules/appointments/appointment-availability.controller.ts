import { Controller, Get, Header, Query } from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { parseAvailabilityQuery } from './appointment-availability.dto';
import { AppointmentAvailabilityService } from './appointment-availability.service';

@Controller('appointments/availability')
@RequireCapability('appointments:availability')
export class AppointmentAvailabilityController {
  constructor(private readonly availability: AppointmentAvailabilityService) {}

  @Get('options')
  @Header('Cache-Control', 'no-store')
  options() {
    return this.availability.options();
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  find(@Query() query: Record<string, unknown>) {
    const { serviceId, ...day } = parseAvailabilityQuery(query);
    return this.availability.find(day, { serviceId });
  }
}
