import type { brandImages } from './brand-images';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  hexColor,
  type BrandingFields,
  type EditableBrandingDto,
  type SalonSettingsDto,
} from './salon-settings.dto';

const BRANDING_TTL_SECONDS = 60;
const singleton = { id: 'default' } as const;
const editableSelect = {
  businessName: true,
  primaryColor: true,
  secondaryColor: true,
} as const;
const publicSelect = {
  ...editableSelect,
  logoUrl: true,
  faviconUrl: true,
} as const;
const editorSelect = {
  ...publicSelect,
  address: true,
  phone: true,
  brNumber: true,
  updatedAt: true,
} as const;
const defaults: EditableBrandingDto = {
  logoUrl: null,
  faviconUrl: null,
  address: null,
  phone: null,
  brNumber: null,
  businessName: '',
  primaryColor: '#2563EB',
  secondaryColor: '#64748B',
  revision: null,
};

function toEditor({
  updatedAt,
  ...fields
}: BrandingFields & { updatedAt: Date }): EditableBrandingDto {
  return { ...fields, revision: updatedAt.toISOString() };
}

function auditFields({
  businessName,
  primaryColor,
  secondaryColor,
  address,
  phone,
  brNumber,
  logoUrl,
  faviconUrl,
}: Omit<EditableBrandingDto, 'revision'>) {
  return {
    businessName,
    primaryColor,
    secondaryColor,
    address,
    phone,
    brNumber,
    logoUrl,
    faviconUrl,
  };
}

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

  async image(name: string) {
    if (!/^(logo|favicon)-[a-f0-9]{64}\.png$/.test(name))
      throw new NotFoundException();
    const url = '/brand/' + name;
    const logo = name.startsWith('logo-');
    const row = await this.prisma.client.salonSettings
      .findUnique({
        where: {
          ...singleton,
          ...(logo ? { logoUrl: url } : { faviconUrl: url }),
        },
        select: { logoPng: logo, faviconPng: !logo },
      })
      .catch(() => {
        throw new ServiceUnavailableException('Brand image unavailable');
      });
    const data = logo ? row?.logoPng : row?.faviconPng;
    if (!data) throw new NotFoundException();
    return data;
  }

  async getBranding(): Promise<SalonSettingsDto> {
    if (!this.redis.enabled) return this.readBranding();

    const row = await this.prisma.client.salonSettings
      .findUnique({ where: singleton, select: { updatedAt: true } })
      .catch(() => {
        throw new ServiceUnavailableException('Salon branding is unavailable');
      });
    if (!row)
      throw new NotFoundException('Salon branding has not been configured');

    // A completed write changes the key even if Redis was down or a reader is still warming the old key.
    const key = `v2:branding:${row.updatedAt.toISOString()}`;
    const cached = await this.redis.get(key).catch(() => undefined);
    if (cached === undefined) return this.readBranding();
    if (cached !== null) {
      const branding = parseCachedBranding(cached);
      if (branding) return branding;
    }

    const branding = await this.readBranding();
    await this.redis
      .set(key, JSON.stringify(branding), BRANDING_TTL_SECONDS)
      .catch(() => false);
    return branding;
  }

  async getEditableBranding(): Promise<EditableBrandingDto> {
    try {
      const row = await this.prisma.client.salonSettings.findUnique({
        where: singleton,
        select: editorSelect,
      });
      return row ? toEditor(row) : defaults;
    } catch {
      throw new ServiceUnavailableException('Salon branding is unavailable');
    }
  }

  async updateBranding(
    {
      revision,
      ...fields
    }: EditableBrandingDto & Awaited<ReturnType<typeof brandImages>>,
    actorUserId: string,
  ): Promise<EditableBrandingDto> {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        // Serialize writes to the singleton, including its first creation.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(41724, 2)::text`;
        const current = await tx.salonSettings.findUnique({
          where: singleton,
          select: editorSelect,
        });
        if ((current?.updatedAt.toISOString() ?? null) !== revision) {
          throw new ConflictException(
            'Salon branding changed. Reload the settings page before saving.',
          );
        }
        if (
          current &&
          (fields.logoUrl === undefined ||
            fields.logoUrl === current.logoUrl) &&
          (fields.faviconUrl === undefined ||
            fields.faviconUrl === current.faviconUrl) &&
          current.businessName === fields.businessName &&
          current.primaryColor === fields.primaryColor &&
          current.secondaryColor === fields.secondaryColor &&
          (fields.address === undefined ||
            fields.address === current.address) &&
          (fields.phone === undefined || fields.phone === current.phone) &&
          (fields.brNumber === undefined ||
            fields.brNumber === current.brNumber)
        )
          return toEditor(current);

        const updatedAt = new Date(
          Math.max(Date.now(), (current?.updatedAt.getTime() ?? 0) + 1),
        );
        const updated = await tx.salonSettings.upsert({
          where: singleton,
          create: { ...singleton, ...fields, updatedAt },
          update: { ...fields, updatedAt },
          select: editorSelect,
        });
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'salon.settings.updated',
            targetType: 'SalonSettings',
            targetId: singleton.id,
            changes: {
              before: current ? auditFields(current) : null,
              after: auditFields(updated),
            },
          },
        });
        return toEditor(updated);
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw new ServiceUnavailableException('Could not save salon branding');
    }
  }

  private async readBranding(): Promise<SalonSettingsDto> {
    let branding: SalonSettingsDto | null;
    try {
      branding = await this.prisma.client.salonSettings.findUnique({
        where: singleton,
        select: publicSelect,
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
