import { BadRequestException } from '@nestjs/common';
import { normalizeEmail } from '../../auth/credentials';

export type CustomerFields = {
  displayName: string;
  phone: string | null;
  normalizedPhone: string | null;
  email: string | null;
};

const controls = /[\p{Cc}\p{Cs}]/u;
const editableFields = ['displayName', 'phone', 'email'];

function readBody(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  ) {
    throw new BadRequestException('Invalid customer fields');
  }
  return input as Record<string, unknown>;
}

function textField(value: unknown, max: number, label: string) {
  if (
    typeof value !== 'string' ||
    controls.test(value) ||
    [...value.trim()].length > max
  )
    throw new BadRequestException(`${label} must be up to ${max} characters`);
  return value.trim();
}

function normalizePhone(phone: string) {
  if (!/^\+?[0-9 ().-]+$/.test(phone)) return null;
  const compact = phone.replace(/[ ().-]/g, '');
  const local = /^(?:0|94)?([1-9]\d{8})$/.exec(compact);
  if (local) return `+94${local[1]}`;
  const international = compact.replace(/^00/, '+');
  if (international.startsWith('+94')) {
    return /^\+94[1-9]\d{8}$/.test(international) ? international : null;
  }
  return /^\+[1-9]\d{6,14}$/.test(international) ? international : null;
}

function fields(input: Record<string, unknown>): CustomerFields {
  const displayName = textField(input.displayName, 160, 'Display name');
  if (!displayName) throw new BadRequestException('Enter a customer name');
  const phone = textField(input.phone ?? '', 32, 'Phone') || null;
  const normalizedPhone = phone ? normalizePhone(phone) : null;
  if (phone && !normalizedPhone) {
    throw new BadRequestException(
      'Enter a Sri Lankan phone number or include the country code',
    );
  }
  const rawEmail = textField(input.email ?? '', 254, 'Email');
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  if (rawEmail && !email)
    throw new BadRequestException('Enter a valid email address');
  return { displayName, phone, normalizedPhone, email };
}

function readRevision(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    throw new BadRequestException('Reload the customer profile before saving');
  return value;
}

export function parseCustomerCreate(input: unknown) {
  return fields(readBody(input, editableFields));
}

export function parseCustomerUpdate(input: unknown) {
  const body = readBody(input, [...editableFields, 'revision']);
  return { fields: fields(body), revision: readRevision(body.revision) };
}

export function parseCustomerArchive(input: unknown) {
  return readRevision(readBody(input, ['revision']).revision);
}

export function parseCustomerId(value: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new BadRequestException('Invalid customer ID');
  return value;
}

export function parseCustomerQuery(query: Record<string, unknown>) {
  const { status = 'active', q = '', page = '1' } = query;
  if (
    (status !== 'active' && status !== 'archived') ||
    typeof page !== 'string' ||
    !/^[1-9]\d{0,5}$/.test(page)
  ) {
    throw new BadRequestException('Invalid customer directory filters');
  }
  return {
    archived: status === 'archived',
    page: Number(page),
    search: textField(q, 80, 'Search'),
  };
}
