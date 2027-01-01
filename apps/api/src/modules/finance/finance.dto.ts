import { BadRequestException } from '@nestjs/common';
import { Prisma, type PaymentMethod } from '../../generated/prisma/client';
import { parseSalonDate, salonClock } from '../schedule-clock';

export function invalid(message = 'Invalid finance fields'): never {
  throw new BadRequestException(message);
}
export function fields(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !keys.includes(k))
  )
    invalid();
  return input as Record<string, unknown>;
}
export function id(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  )
    invalid();
  return value.toLowerCase();
}
function message(value: unknown, min = 3, max = 250) {
  if (
    typeof value !== 'string' ||
    value.trim().length < min ||
    value.trim().length > max ||
    /\p{Cc}/u.test(value)
  )
    invalid();
  return value.trim();
}
function optional(value: unknown, max = 250) {
  return value == null || value === '' ? null : message(value, 1, max);
}
function revision(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    invalid();
  return value;
}
export function money(value: unknown, zero = false) {
  if (
    typeof value !== 'string' ||
    !/^\d{1,12}(\.\d{1,2})?$/.test(value) ||
    (!zero && !/[1-9]/.test(value))
  )
    invalid('Enter a valid LKR amount');
  return new Prisma.Decimal(value);
}
export function date(value: unknown) {
  const parsed = parseSalonDate(value);
  if (!parsed || parsed > salonClock().date)
    invalid('Choose today or an earlier date');
  return parsed;
}
export function method(value: unknown): PaymentMethod {
  if (value !== 'CASH' && value !== 'CARD' && value !== 'BANK_TRANSFER')
    invalid();
  return value;
}
export function category(input: unknown, edit: boolean) {
  const data = fields(
    input,
    edit ? ['requestId', 'revision', 'name', 'active'] : ['requestId', 'name'],
  );
  if (edit && typeof data.active !== 'boolean') invalid();
  return {
    requestId: id(data.requestId),
    revision: edit ? revision(data.revision) : undefined,
    name: message(data.name, 2, 80),
    active: data.active !== false,
  };
}
export function expense(input: unknown, edit: boolean) {
  const data = fields(input, [
    'requestId',
    'categoryId',
    'description',
    'reference',
    'amount',
    'method',
    'paidOn',
    ...(edit ? ['revision'] : []),
  ]);
  const reference = optional(data.reference, 80);
  if (reference && /\d{13,}/.test(reference.replace(/[ ._/-]/g, '')))
    invalid('Do not record card numbers');
  return {
    requestId: id(data.requestId),
    revision: edit ? revision(data.revision) : undefined,
    values: {
      categoryId: id(data.categoryId),
      description: message(data.description),
      reference,
      amount: money(data.amount),
      method: method(data.method),
      paidOn: date(data.paidOn),
    },
  };
}
export function decision(input: unknown, reverse: boolean) {
  const data = fields(input, [
    'requestId',
    'revision',
    'source',
    'confirmed',
    reverse ? 'reason' : 'allowDuplicate',
  ]);
  if (data.confirmed !== true) invalid('Confirm this transaction');
  const source = data.source ?? null;
  if (
    source !== null &&
    source !== 'DRAWER' &&
    source !== 'OUTSIDE' &&
    source !== 'UNASSIGNED'
  )
    invalid();
  return {
    requestId: id(data.requestId),
    revision: revision(data.revision),
    source: source as string | null,
    reason: reverse ? message(data.reason) : null,
    allowDuplicate: data.allowDuplicate === true,
  };
}
export function attachment(input: unknown) {
  const data = fields(input, ['requestId', 'revision']);
  if (typeof data.revision !== 'string' || !/^\d+$/.test(data.revision))
    invalid();
  return {
    requestId: id(data.requestId),
    revision: revision(Number(data.revision)),
  };
}
export function openDrawer(input: unknown) {
  const data = fields(input, ['requestId', 'opening']);
  return { requestId: id(data.requestId), opening: money(data.opening, true) };
}
export function movement(input: unknown) {
  const data = fields(input, ['requestId', 'kind', 'amount', 'reason']);
  const kind = data.kind;
  if (
    typeof kind !== 'string' ||
    !['ADDITION', 'DEPOSIT', 'WITHDRAWAL', 'ADJUST_UP', 'ADJUST_DOWN'].includes(
      kind,
    )
  )
    invalid();
  const value = money(data.amount);
  return {
    requestId: id(data.requestId),
    kind,
    amount: ['ADDITION', 'ADJUST_UP'].includes(kind) ? value : value.negated(),
    reason: message(data.reason),
  };
}
export function closeDrawer(input: unknown) {
  const data = fields(input, [
    'requestId',
    'revision',
    'counted',
    'notes',
    'confirmed',
  ]);
  if (data.confirmed !== true) invalid();
  return {
    requestId: id(data.requestId),
    revision: revision(data.revision),
    counted: money(data.counted, true),
    notes: optional(data.notes),
  };
}
export function pageNumber(value: unknown = '1') {
  if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value)) invalid();
  return Number(value);
}
export function list(input: unknown) {
  const data = fields(input, [
    'page',
    'categoryId',
    'method',
    'from',
    'to',
    'status',
  ]);
  const from = data.from === undefined ? undefined : date(data.from);
  const to = data.to === undefined ? undefined : date(data.to);
  if (from && to && from > to) invalid();
  const status = data.status;
  if (
    status !== undefined &&
    status !== 'DRAFT' &&
    status !== 'PENDING' &&
    status !== 'REJECTED' &&
    status !== 'POSTED' &&
    status !== 'REVERSED'
  )
    invalid();
  const where: Prisma.ExpenseWhereInput = {
    categoryId: data.categoryId === undefined ? undefined : id(data.categoryId),
    method: data.method === undefined ? undefined : method(data.method),
    paidOn: { gte: from, lte: to },
    ...(status === 'DRAFT'
      ? { postedAt: null, submitted: false }
      : status === 'PENDING'
        ? { postedAt: null, submitted: true, rejection: null }
        : status === 'REJECTED'
          ? { rejection: { isNot: null } }
          : status === 'POSTED'
            ? { postedAt: { not: null }, reversal: null }
            : status === 'REVERSED'
              ? { reversal: { isNot: null } }
              : {}),
  };
  return { page: pageNumber(data.page), where };
}
export function daily(input: unknown) {
  const data = fields(input, ['date']);
  return data.date === undefined ? salonClock().date : date(data.date);
}
