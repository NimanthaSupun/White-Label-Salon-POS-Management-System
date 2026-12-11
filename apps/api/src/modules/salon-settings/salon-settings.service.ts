import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../redis/redis.service';
import type { SalonSettingsDto } from './salon-settings.dto';

const BRANDING_CACHE_KEY = 'v1:branding';
const BRANDING_TTL_SECONDS = 60;
const hexColor = /^#[0-9a-f]{6}$/i;

function parseCachedBranding(cached: string): SalonSettingsDto | null {
  let value: unknown;
  try {
    value = JSON.parse(cached);
  } catch {
    return null;
  }

  if (value === null || typeof value !== 'object') return null;

  const { businessName, logoUrl, faviconUrl, primaryColor, secondaryColor } =
    value as Record<string, unknown>;
  if (
    typeof businessName !== 'string' ||
    !businessName.trim() ||
    (logoUrl !== null && typeof logoUrl !== 'string') ||
    (faviconUrl !== null && typeof faviconUrl !== 'string') ||
    typeof primaryColor !== 'string' ||
    !hexColor.test(primaryColor) ||
    typeof secondaryColor !== 'string' ||
    !hexColor.test(secondaryColor)
  ) {
    return null;
  }

  return { businessName, logoUrl, faviconUrl, primaryColor, secondaryColor };
}

@Injectable()
export class SalonSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getBranding(): Promise<SalonSettingsDto> {
    if (!this.redis.enabled) return this.readBranding();

    const cached = await this.redis
      .get(BRANDING_CACHE_KEY)
      .catch(() => undefined);
    if (cached === undefined) return this.readBranding();
    if (cached !== null) {
      const branding = parseCachedBranding(cached);
      if (branding) return branding;
    }

    const branding = await this.readBranding();
    await this.redis
      .set(BRANDING_CACHE_KEY, JSON.stringify(branding), BRANDING_TTL_SECONDS)
      .catch(() => false);
    return branding;
  }

  private async readBranding(): Promise<SalonSettingsDto> {
    let branding: SalonSettingsDto | null;
    try {
      branding = await this.prisma.client.salonSettings.findUnique({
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

    if (!branding) {
      throw new NotFoundException('Salon branding has not been configured');
    }

    return branding;
  }
}
