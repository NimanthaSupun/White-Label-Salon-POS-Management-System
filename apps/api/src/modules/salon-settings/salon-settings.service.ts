import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { SalonSettingsDto } from './salon-settings.dto';

@Injectable()
export class SalonSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getBranding(): Promise<SalonSettingsDto> {
    const settings = await this.readBranding();

    if (!settings) {
      throw new NotFoundException('Salon branding has not been configured');
    }

    return settings;
  }

  private async readBranding() {
    try {
      return await this.prisma.client.salonSettings.findUnique({
        where: { id: 'default' },
        select: {
          businessName: true,
          logoUrl: true,
          faviconUrl: true,
          primaryColor: true,
          secondaryColor: true,
        },
      });
    } catch {
      throw new ServiceUnavailableException('Salon branding is unavailable');
    }
  }
}
