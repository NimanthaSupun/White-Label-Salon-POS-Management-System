import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { brandImages, maxImageBytes, type BrandFiles } from './brand-images';
import {
  UploadedFiles,
  UseInterceptors,
  StreamableFile,
  Param,
  Body,
  Controller,
  Get,
  Header,
  Patch,
  Req,
} from '@nestjs/common';
import { Public, RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { parseBrandingUpdate } from './salon-settings.dto';
import { SalonSettingsService } from './salon-settings.service';

@Controller('salon/settings')
export class SalonSettingsController {
  constructor(private readonly settings: SalonSettingsService) {}

  @Public()
  @Get('images/:name')
  @Header('Cache-Control', 'no-cache')
  @Header('X-Content-Type-Options', 'nosniff')
  async image(@Param('name') name: string) {
    return new StreamableFile(await this.settings.image(name), {
      type: 'image/png',
    });
  }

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
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'logo', maxCount: 1 },
        { name: 'favicon', maxCount: 1 },
      ],
      {
        limits: {
          files: 2,
          fileSize: maxImageBytes + 1,
          fields: 10,
          fieldSize: 4096,
          parts: 14,
        },
      },
    ),
  )
  async updateBranding(
    @Req() request: AuthRequest,
    @Body() body: unknown,
    @UploadedFiles() files?: BrandFiles,
  ) {
    const { user } = authenticatedSession(request);
    if (files && body && typeof body === 'object' && !Array.isArray(body)) {
      const { removeLogo, removeFavicon, revision, ...values } = body as Record<
        string,
        unknown
      >;
      const fields = parseBrandingUpdate({
        ...values,
        revision: revision === '' ? null : revision,
      });
      const images = await brandImages(files, removeLogo, removeFavicon);
      return this.settings.updateBranding({ ...fields, ...images }, user.id);
    }
    return this.settings.updateBranding(parseBrandingUpdate(body), user.id);
  }
}
