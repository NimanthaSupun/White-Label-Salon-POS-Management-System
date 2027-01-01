import { parseSalonDate, salonClock } from '../schedule-clock';
import { BadRequestException } from '@nestjs/common';
import { normalizeEmail } from '../../auth/credentials';
import { normalizeContactPhone } from '../contact-phone';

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

function fields(input: Record<string, unknown>): CustomerFields {
  const displayName = textField(input.displayName, 160, 'Display name');
  if (!displayName) throw new BadRequestException('Enter a customer name');
  const phone = textField(input.phone ?? '', 32, 'Phone') || null;
  const normalizedPhone = phone ? normalizeContactPhone(phone) : null;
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

export function parseHistoryQuery(query: Record<string, unknown>) {
  const { salesPage = '1', visitsPage = '1' } = readBody(query, [
    'salesPage',
    'visitsPage',
  ]);
  function page(value: unknown) {
    if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value))
      throw new BadRequestException('Invalid customer history page');
    return Number(value);
  }
  return { salesPage: page(salesPage), visitsPage: page(visitsPage) };
}

export function carePage(query: Record<string, unknown>) {
  const { page = '1' } = query;
  if (
    Object.keys(query).some((k) => k !== 'page') ||
    typeof page !== 'string' ||
    !/^[1-9]\d{0,5}$/.test(page)
  )
    throw new BadRequestException('Invalid history page');
  return Number(page);
}

function note(value: unknown, max: number) {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    controls.test(value.replace(/[\r\n]/g, ''))
  )
    throw new BadRequestException('Invalid care details');
  return value.trim() || null;
}

export function parseCare(input: unknown) {
  const fields = ['kind', 'revision'];
  const kind =
    input && typeof input === 'object' && 'kind' in input ? input.kind : null;
  if (kind === 'withdraw') {
    const body = readBody(input, [...fields, 'confirmed']);
    if (body.confirmed !== true)
      throw new BadRequestException('Confirm removal');
    return { kind, revision: readRevision(body.revision) } as const;
  }
  const profile = kind === 'profile';
  if (!profile && kind !== 'treatment')
    throw new BadRequestException('Invalid care action');
  const body = readBody(input, [
    ...fields,
    'consent',
    ...(profile
      ? ['birthDate', 'allergies', 'skinNotes']
      : ['lineId', 'formula', 'colourCode', 'notes']),
  ]);
  if (body.consent !== true) throw new BadRequestException('Consent required');
  const revision = readRevision(body.revision);
  if (kind === 'profile') {
    const birthDate =
      body.birthDate === '' ? null : parseSalonDate(body.birthDate);
    if (body.birthDate !== '' && (!birthDate || birthDate > salonClock().date))
      throw new BadRequestException('Invalid birth date');
    const data = {
      birthDate,
      allergies: note(body.allergies, 1000),
      skinNotes: note(body.skinNotes, 1000),
    };
    if (!Object.values(data).some(Boolean))
      throw new BadRequestException('Enter profile details');
    return { kind, revision, data } as const;
  }
  if (typeof body.lineId !== 'string')
    throw new BadRequestException('Select a service');
  const data = {
    formula: note(body.formula, 1000),
    colourCode: textField(body.colourCode, 100, 'Colour code') || null,
    notes: note(body.notes, 1500),
  };
  if (!Object.values(data).some(Boolean))
    throw new BadRequestException('Enter treatment details');
  return {
    kind,
    revision,
    lineId: parseCustomerId(body.lineId),
    data,
  } as const;
}
