import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../../auth/access';
import { SalonSettingsService } from './salon-settings.service';

@Controller('salon/settings')
export class SalonSettingsController {
  constructor(private readonly settings: SalonSettingsService) {}

  @Get()
  @Public()
  @Header('Cache-Control', 'no-store')
  getBranding() {
    return this.settings.getBranding();
  }
}
