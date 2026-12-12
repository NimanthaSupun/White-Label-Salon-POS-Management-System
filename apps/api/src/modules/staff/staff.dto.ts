import { BadRequestException } from '@nestjs/common';

export type StaffFields = {
  employeeCode: string;
  displayName: string;
  phone: string | null;
  hiredOn: Date | null;
  canTakeBookings: boolean;
};

const fieldNames = [
  'employeeCode',
  'displayName',
  'phone',
  'hiredOn',
  'canTakeBookings',
] as const;
const controls = /[\p{Cc}\p{Cs}]/u;

function readFields(input: unknown, allowed: readonly string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !allowed.includes(key))
  ) {
    throw new BadRequestException('Invalid staff fields');
  }
  return input as Record<string, unknown>;
}

function readText(value: unknown, max: number, label: string): string {
  if (
    typeof value !== 'string' ||
    controls.test(value) ||
    [...value.trim()].length > max
  ) {
    throw new BadRequestException(`${label} must be up to ${max} characters`);
  }
  return value.trim();
}

function readStaffFields(fields: Record<string, unknown>): StaffFields {
  const employeeCode = readText(fields.employeeCode, 40, 'Employee code');
  const displayName = readText(fields.displayName, 160, 'Display name');
  if (!employeeCode || !displayName) {
    throw new BadRequestException('Enter a display name and employee code');
  }

  const phone =
    fields.phone == null ? null : readText(fields.phone, 32, 'Phone') || null;
  let hiredOn: Date | null = null;
  if (fields.hiredOn != null && fields.hiredOn !== '') {
    if (
      typeof fields.hiredOn !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(fields.hiredOn) ||
      fields.hiredOn.startsWith('0000-')
    ) {
      throw new BadRequestException('Enter a valid hire date');
    }
    hiredOn = new Date(`${fields.hiredOn}T00:00:00.000Z`);
    if (
      Number.isNaN(hiredOn.getTime()) ||
      hiredOn.toISOString().slice(0, 10) !== fields.hiredOn
    ) {
      throw new BadRequestException('Enter a valid hire date');
    }
  }

  if (typeof fields.canTakeBookings !== 'boolean') {
    throw new BadRequestException('Booking eligibility must be a boolean');
  }
  return {
    employeeCode,
    displayName,
    phone,
    hiredOn,
    canTakeBookings: fields.canTakeBookings,
  };
}

function readRevision(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) {
    throw new BadRequestException('Reload the profile and try again');
  }
  return value;
}

export function parseStaffCreate(input: unknown) {
  return readStaffFields(readFields(input, fieldNames));
}

export function parseStaffUpdate(input: unknown) {
  const fields = readFields(input, [...fieldNames, 'revision']);
  return {
    fields: readStaffFields(fields),
    revision: readRevision(fields.revision),
  };
}

export function parseStaffArchive(input: unknown) {
  return readRevision(readFields(input, ['revision']).revision);
}

export function parseStaffId(value: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw new BadRequestException('Invalid staff profile ID');
  }
  return value;
}

export function parseStaffQuery(query: Record<string, unknown>) {
  const { status = 'active', q = '', page = '1' } = query;
  if (
    (status !== 'active' && status !== 'archived') ||
    typeof page !== 'string' ||
    !/^[1-9]\d{0,5}$/.test(page)
  ) {
    throw new BadRequestException('Invalid staff directory filters');
  }
  return {
    archived: status === 'archived',
    search: readText(q, 80, 'Search'),
    page: Number(page),
  };
}
