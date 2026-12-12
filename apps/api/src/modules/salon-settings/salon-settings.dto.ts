import { BadRequestException } from '@nestjs/common';

export interface BrandingFields {
  businessName: string;
  primaryColor: string;
  secondaryColor: string;
}

export interface SalonSettingsDto extends BrandingFields {
  logoUrl: string | null;
  faviconUrl: string | null;
}

export interface EditableBrandingDto extends BrandingFields {
  revision: string | null;
}

export const hexColor = /^#[0-9a-f]{6}$/i;

const editableKeys = new Set([
  'businessName',
  'primaryColor',
  'secondaryColor',
  'revision',
]);

export function parseBrandingUpdate(input: unknown): EditableBrandingDto {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !editableKeys.has(key))
  ) {
    throw new BadRequestException('Invalid branding fields');
  }

  const { businessName, primaryColor, secondaryColor, revision } =
    input as Record<string, unknown>;
  const name = typeof businessName === 'string' ? businessName.trim() : '';
  if (!name || [...name].length > 200 || /\p{Cc}/u.test(name)) {
    throw new BadRequestException('Enter a salon name of up to 200 characters');
  }
  if (
    typeof primaryColor !== 'string' ||
    !hexColor.test(primaryColor) ||
    typeof secondaryColor !== 'string' ||
    !hexColor.test(secondaryColor)
  ) {
    throw new BadRequestException('Enter both brand colors in #RRGGBB format');
  }
  if (
    revision !== null &&
    (typeof revision !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(revision))
  ) {
    throw new BadRequestException('Reload the settings page and try again');
  }

  return {
    businessName: name,
    primaryColor: primaryColor.toUpperCase(),
    secondaryColor: secondaryColor.toUpperCase(),
    revision,
  };
}
