import { BadRequestException } from '@nestjs/common';
import { normalizeEmail } from '../../auth/credentials';
import { normalizeContactPhone } from '../contact-phone';

const editable = ['name', 'phone', 'email', 'address'];
const controls = /[\p{Cc}\p{Cs}]/u;

function readBody(input: unknown, keys: readonly string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  )
    throw new BadRequestException('Invalid supplier fields');
  return input as Record<string, unknown>;
}

function text(value: unknown, max: number, label: string, multiline = false) {
  if (typeof value !== 'string')
    throw new BadRequestException(`Enter ${label} of up to ${max} characters`);
  const normalized = multiline ? value.replace(/\r\n?/g, '\n') : value;
  const checked = multiline ? normalized.replace(/\n/g, '') : normalized;
  if (controls.test(checked) || [...normalized.trim()].length > max)
    throw new BadRequestException(`Enter ${label} of up to ${max} characters`);
  return normalized.trim();
}

function fields(body: Record<string, unknown>) {
  const name = text(body.name, 160, 'a supplier name');
  if (!name) throw new BadRequestException('Enter a supplier name');
  const phone = text(body.phone ?? '', 32, 'a phone number') || null;
  if (phone && !normalizeContactPhone(phone))
    throw new BadRequestException(
      'Enter a Sri Lankan phone number or include the country code',
    );
  const rawEmail = text(body.email ?? '', 254, 'an email address');
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  if (rawEmail && !email)
    throw new BadRequestException('Enter a valid email address');
  return {
    name,
    phone,
    email,
    address: text(body.address ?? '', 500, 'an address', true) || null,
  };
}

export function parseSupplierId(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  )
    throw new BadRequestException('Choose a valid supplier reference');
  return value.toLowerCase();
}

function revision(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    throw new BadRequestException('Reload the supplier profile before saving');
  return value;
}

export function parseSupplierCreate(input: unknown) {
  const body = readBody(input, [...editable, 'requestId']);
  return {
    fields: fields(body),
    requestId:
      body.requestId === undefined
        ? undefined
        : parseSupplierId(body.requestId),
  };
}

export function parseSupplierUpdate(input: unknown) {
  const body = readBody(input, [...editable, 'revision']);
  return { fields: fields(body), revision: revision(body.revision) };
}

export function parseSupplierRevision(input: unknown) {
  return revision(readBody(input, ['revision']).revision);
}

export function parseSupplierQuery(query: Record<string, unknown>) {
  const { status = 'active', q = '', page = '1' } = query;
  if (
    Object.keys(query).some((key) => !['status', 'q', 'page'].includes(key)) ||
    (status !== 'active' && status !== 'archived') ||
    typeof page !== 'string' ||
    !/^[1-9]\d{0,5}$/.test(page)
  )
    throw new BadRequestException('Invalid supplier directory filters');
  return {
    archived: status === 'archived',
    page: Number(page),
    search: text(q, 80, 'a search term').replace(/[\\%_]/g, '\\$&'),
  };
}
