import { BadRequestException } from '@nestjs/common';

import { normalizeContactPhone } from '../contact-phone';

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
  logoUrl?: string | null;
  faviconUrl?: string | null;
  address?: string | null;
  phone?: string | null;
  brNumber?: string | null;
  revision: string | null;
}

export const hexColor = /^#[0-9a-f]{6}$/i;

const editableKeys = new Set([
  'businessName',
  'primaryColor',
  'secondaryColor',
  'address',
  'phone',
  'brNumber',
  'revision',
]);

function receiptText(
  raw: unknown,
  name: string,
  limit: number,
  multiline = false,
) {
  if (raw === null) return null;
  if (typeof raw !== 'string')
    throw new BadRequestException('Invalid receipt field');
  const text = multiline ? raw.replace(/\r\n/g, '\n') : raw;
  const printable = multiline ? text.replaceAll('\n', '') : text;
  if (
    /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(printable) ||
    [...text.trim()].length > limit
  )
    throw new BadRequestException(
      `Invalid ${name}. Use up to ${limit} characters`,
    );
  return text.trim() || null;
}

export function parseBrandingUpdate(input: unknown): EditableBrandingDto {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !editableKeys.has(key))
  ) {
    throw new BadRequestException('Invalid branding fields');
  }

  const {
    businessName,
    primaryColor,
    secondaryColor,
    address,
    phone,
    brNumber,
    revision,
  } = input as Record<string, unknown>;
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

  const contact = receiptText(phone ?? null, 'phone', 32);
  if (contact && !normalizeContactPhone(contact))
    throw new BadRequestException({
      code: 'settings_phone',
      message: 'Enter a Sri Lankan phone number or include the country code',
    });
  return {
    ...(address !== undefined
      ? { address: receiptText(address, 'address', 500, true) }
      : {}),
    ...(phone !== undefined ? { phone: contact } : {}),
    ...(brNumber !== undefined
      ? { brNumber: receiptText(brNumber, 'registration number', 100) }
      : {}),
    businessName: name,
    primaryColor: primaryColor.toUpperCase(),
    secondaryColor: secondaryColor.toUpperCase(),
    revision,
  };
}
