import { BadRequestException } from '@nestjs/common';
import { parseSalonDate, salonClock } from '../schedule-clock';

function record(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  )
    throw new BadRequestException('Invalid inventory fields');
  return input as Record<string, unknown>;
}

export function inventoryId(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  )
    throw new BadRequestException('Choose a valid inventory reference');
  return value.toLowerCase();
}

function revision(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    throw new BadRequestException(
      'Reload the goods receipt before changing it',
    );
  return value;
}

const headerFields = ['supplierId', 'receivedOn', 'supplierReference'];
function header(body: Record<string, unknown>) {
  const receivedOn = parseSalonDate(body.receivedOn);
  if (!receivedOn || receivedOn > salonClock().date)
    throw new BadRequestException('Choose a received date of today or earlier');
  const reference = body.supplierReference ?? '';
  if (
    typeof reference !== 'string' ||
    [...reference.trim()].length > 100 ||
    /[\p{Cc}\p{Cs}]/u.test(reference)
  )
    throw new BadRequestException(
      'Enter a supplier reference of up to 100 characters',
    );
  return {
    supplierId: inventoryId(body.supplierId),
    receivedOn,
    supplierReference: reference.trim() || null,
  };
}

export function parseReceiptCreate(input: unknown) {
  const body = record(input, [...headerFields, 'requestId']);
  return { ...header(body), requestId: inventoryId(body.requestId) };
}

export function parseReceiptHeader(input: unknown) {
  const body = record(input, [...headerFields, 'revision']);
  return { fields: header(body), revision: revision(body.revision) };
}

export function parseLine(input: unknown) {
  const body = record(input, [
    'requestId',
    'revision',
    'productId',
    'quantity',
    'unitCost',
  ]);
  const { quantity, unitCost } = body;
  if (
    typeof quantity !== 'string' ||
    !/^\d{1,11}(?:\.\d{1,3})?$/.test(quantity) ||
    !/[1-9]/.test(quantity)
  )
    throw new BadRequestException(
      'Enter a positive quantity with up to three decimal places',
    );
  if (
    typeof unitCost !== 'string' ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(unitCost)
  )
    throw new BadRequestException(
      'Enter a nonnegative unit cost with up to two decimal places',
    );
  return {
    requestId: inventoryId(body.requestId),
    revision: revision(body.revision),
    productId: inventoryId(body.productId),
    quantity,
    unitCost,
  };
}

export function parseReceiptRevision(input: unknown) {
  return revision(record(input, ['revision']).revision);
}

function readPage(value: unknown = '1') {
  if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value))
    throw new BadRequestException('Choose a valid page');
  return Number(value);
}

export function parseReceiptList(input: unknown): {
  status: 'DRAFT' | 'POSTED';
  page: number;
} {
  const { status = 'DRAFT', page } = record(input, ['status', 'page']);
  if (status !== 'DRAFT' && status !== 'POSTED')
    throw new BadRequestException('Choose a valid receipt status');
  return { status, page: readPage(page) };
}

export function parseMovementList(input: unknown) {
  const { productId, page } = record(input, ['productId', 'page']);
  return {
    productId:
      productId === undefined || productId === ''
        ? undefined
        : inventoryId(productId),
    page: readPage(page),
  };
}

export function parseLowStockList(input: unknown) {
  const { q = '', page } = record(input, ['q', 'page']);
  if (
    typeof q !== 'string' ||
    /[\p{Cc}\p{Cs}]/u.test(q) ||
    [...q.trim()].length > 80
  )
    throw new BadRequestException(
      'Enter a stock search term of up to 80 characters',
    );
  return { search: q.trim().replace(/[\\%_]/g, '\\$&'), page: readPage(page) };
}
