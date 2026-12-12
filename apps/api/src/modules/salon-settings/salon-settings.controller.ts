import { Body, Controller, Get, Header, Patch, Req } from '@nestjs/common';
import { Public, RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { parseBrandingUpdate } from './salon-settings.dto';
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

@Controller('admin/settings')
@RequireCapability('settings:write')
export class AdminSalonSettingsController {
  constructor(private readonly settings: SalonSettingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  getEditableBranding() {
    return this.settings.getEditableBranding();
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  updateBranding(@Req() request: AuthRequest, @Body() body: unknown) {
    const { user } = authenticatedSession(request);
    return this.settings.updateBranding(parseBrandingUpdate(body), user.id);
  }
}
