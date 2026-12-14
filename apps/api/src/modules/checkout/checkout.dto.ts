import { BadRequestException } from '@nestjs/common';

function body(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  )
    throw new BadRequestException('Invalid checkout fields');
  return input as Record<string, unknown>;
}

export function checkoutId(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  )
    throw new BadRequestException('Choose a valid checkout reference');
  return value.toLowerCase();
}

function optionalId(value: unknown) {
  return value == null || value === '' ? null : checkoutId(value);
}

function revision(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    throw new BadRequestException('Reload the draft before saving');
  return value;
}

function lineValues({ quantity, staffId, unitPrice }: Record<string, unknown>) {
  if (
    typeof quantity !== 'string' ||
    !/^\d{1,3}(?:\.\d{1,3})?$/.test(quantity) ||
    !/[1-9]/.test(quantity)
  )
    throw new BadRequestException('Enter a positive quantity up to 999.999');
  const price = unitPrice == null || unitPrice === '' ? null : unitPrice;
  if (
    price !== null &&
    (typeof price !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(price))
  )
    throw new BadRequestException(
      'Enter a nonnegative price with up to two decimal places',
    );
  return { quantity, staffId: optionalId(staffId), unitPrice: price };
}

export function readDraftCreate(input: unknown) {
  return checkoutId(body(input, ['requestId']).requestId);
}

export function readCustomer(input: unknown) {
  const data = body(input, ['customerId', 'revision']);
  return {
    customerId: optionalId(data.customerId),
    revision: revision(data.revision),
  };
}

const editKeys = ['quantity', 'staffId', 'unitPrice', 'revision'];

export function readLineCreate(input: unknown): ReturnType<
  typeof lineValues
> & {
  kind: 'service' | 'product';
  itemId: string;
  requestId: string;
  revision: string;
} {
  const data = body(input, [...editKeys, 'kind', 'itemId', 'requestId']);
  if (data.kind !== 'service' && data.kind !== 'product')
    throw new BadRequestException('Choose a service or retail product');
  return {
    ...lineValues(data),
    kind: data.kind,
    itemId: checkoutId(data.itemId),
    requestId: checkoutId(data.requestId),
    revision: revision(data.revision),
  };
}

export function readLineUpdate(input: unknown) {
  const data = body(input, editKeys);
  return { ...lineValues(data), revision: revision(data.revision) };
}

export function readDraftRevision(input: unknown) {
  return revision(body(input, ['revision']).revision);
}

export function readDraftList(input: unknown) {
  const { page = '1' } = body(input, ['page']);
  if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page))
    throw new BadRequestException('Choose a valid page');
  return Number(page);
}
