import { Controller, Get, Header } from '@nestjs/common';
import { SalonSettingsService } from './salon-settings.service';

@Controller('salon/settings')
export class SalonSettingsController {
  constructor(private readonly settings: SalonSettingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  getBranding() {
    return this.settings.getBranding();
  }
}
