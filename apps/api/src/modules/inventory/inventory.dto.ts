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
    'lotNumber',
    'expiresOn',
  ]);
  const { quantity, unitCost, lotNumber = '', expiresOn = '' } = body;
  if (
    typeof lotNumber !== 'string' ||
    lotNumber.trim().length > 80 ||
    /[\p{Cc}\p{Cs}]/u.test(lotNumber)
  )
    throw new BadRequestException('Invalid batch number');
  const expiry = parseSalonDate(expiresOn);
  if (expiresOn !== '' && (!expiry || expiry < salonClock().date))
    throw new BadRequestException({
      code: 'receipt_expired',
      message: 'Check expiry date',
    });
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
    ...(expiry ? { expiresOn: expiry } : {}),
    ...(lotNumber.trim() ? { lotNumber: lotNumber.trim() } : {}),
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

export function parseBatchList(input: unknown) {
  const { filter = 'ALL', ...query } = record(input, ['q', 'page', 'filter']);
  if (
    typeof filter !== 'string' ||
    !['ALL', 'UNKNOWN', 'EXPIRED', 'SOON'].includes(filter)
  )
    throw new BadRequestException('Invalid batch filter');
  return { ...parseLowStockList(query), filter };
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

function explanation(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.trim().length < 3 ||
    value.trim().length > 250 ||
    /\p{Cc}/u.test(value)
  )
    throw new BadRequestException(
      'Enter a reason or evidence of 3 to 250 characters',
    );
  return value.trim();
}
export function parseStockChange(
  input: unknown,
  operation: 'COUNT' | 'ADJUST' | 'OPENING',
) {
  const fields =
    operation === 'COUNT'
      ? ['countedQuantity', 'unitCost']
      : operation === 'OPENING'
        ? ['totalValue', 'evidence']
        : ['kind', 'quantity', 'unitCost'];
  const data = record(input, [
    'requestId',
    'productId',
    'revision',
    'reason',
    ...fields,
  ]);
  const kind = operation === 'ADJUST' ? data.kind : operation;
  if (
    typeof kind !== 'string' ||
    (operation === 'ADJUST' &&
      !['GAIN', 'LOSS', 'DAMAGE', 'SPOILAGE', 'WASTE'].includes(kind))
  )
    throw new BadRequestException('Invalid stock change');
  const { unitCost, totalValue, revision } = data;
  const quantity = operation === 'COUNT' ? data.countedQuantity : data.quantity;
  if (typeof revision !== 'string' || revision.length > 80 || !revision)
    throw new BadRequestException('Reload stock');
  if (
    operation !== 'OPENING' &&
    (typeof quantity !== 'string' ||
      !/^\d{1,11}(\.\d{1,3})?$/.test(quantity) ||
      (operation === 'ADJUST' && !/[1-9]/.test(quantity)))
  )
    throw new BadRequestException('Invalid stock quantity');
  if (
    unitCost !== undefined &&
    (typeof unitCost !== 'string' || !/^\d{1,12}(\.\d{1,2})?$/.test(unitCost))
  )
    throw new BadRequestException('Invalid acquisition cost');
  if (
    operation === 'OPENING' &&
    (typeof totalValue !== 'string' ||
      !/^\d{1,28}(\.\d{1,6})?$/.test(totalValue))
  )
    throw new BadRequestException('Invalid opening value');
  return {
    requestId: inventoryId(data.requestId),
    productId: inventoryId(data.productId),
    kind,
    revision,
    reason: explanation(data.reason),
    quantity: typeof quantity === 'string' ? quantity : undefined,
    unitCost,
    totalValue: typeof totalValue === 'string' ? totalValue : undefined,
    evidence: operation === 'OPENING' ? explanation(data.evidence) : undefined,
  };
}

export function parseTransfer(input: unknown) {
  const data = record(input, [
    'requestId',
    'productId',
    'revision',
    'direction',
    'quantity',
    'factor',
    'internalUnit',
    'reason',
    'confirmed',
  ]);
  const { revision, direction, quantity, factor, internalUnit } = data;
  if (
    data.confirmed !== true ||
    typeof revision !== 'string' ||
    !revision ||
    revision.length > 80 ||
    (direction !== 'TO_INTERNAL' && direction !== 'TO_RETAIL') ||
    typeof quantity !== 'string' ||
    !/^\d{1,11}(?:\.\d{1,3})?$/.test(quantity) ||
    !/[1-9]/.test(quantity) ||
    typeof factor !== 'string' ||
    !/^\d{1,9}(?:\.\d{1,3})?$/.test(factor) ||
    !/[1-9]/.test(factor) ||
    typeof internalUnit !== 'string' ||
    !internalUnit ||
    internalUnit.length > 24
  )
    throw new BadRequestException('Check transfer details');
  return {
    id: inventoryId(data.requestId),
    productId: inventoryId(data.productId),
    revision,
    direction,
    quantity,
    factor,
    internalUnit,
    reason: explanation(data.reason),
  };
}
