import { Body, Controller, Get, Header, Patch, Req } from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { parseOpeningHours } from './business-hours.dto';
import { BusinessHoursService } from './business-hours.service';

@Controller('admin/business-hours')
@RequireCapability('settings:write')
export class BusinessHoursController {
  constructor(private readonly hours: BusinessHoursService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  getWeeklyHours() {
    return this.hours.getWeeklyHours();
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  saveWeeklyHours(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.hours.saveWeeklyHours(
      parseOpeningHours(input),
      authenticatedSession(request).user.id,
    );
  }
}
