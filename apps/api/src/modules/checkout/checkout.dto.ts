import { createHash } from 'node:crypto';
import { overrides } from '../inventory/recipes';
import { BadRequestException } from '@nestjs/common';

export function body(input: unknown, keys: string[]) {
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

export function readDraftList(input: unknown): {
  page: number;
  status: 'DRAFT' | 'POSTED';
} {
  const { page = '1', status = 'DRAFT' } = body(input, ['page', 'status']);
  if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page))
    throw new BadRequestException('Choose a valid page');
  if (status !== 'DRAFT' && status !== 'POSTED')
    throw new BadRequestException('Choose draft or posted sales');
  return { page: Number(page), status };
}

function money(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value))
    throw new BadRequestException(
      'Enter payment amounts with up to two decimal places',
    );
  const [whole, fraction = ''] = value.split('.');
  return `${whole.replace(/^0+(?=\d)/, '')}.${fraction.padEnd(2, '0')}`;
}

export function positiveMoney(value: unknown) {
  const amount = money(value);
  if (amount === '0.00')
    throw new BadRequestException('Use positive payment amounts');
  return amount;
}

export function payment(input: unknown): {
  method: 'CASH' | 'CARD' | 'BANK_TRANSFER';
  amount: string;
  cashTendered: string | null;
  reference: string | null;
} {
  const {
    method,
    amount: value,
    cashTendered,
    reference,
  } = body(input, ['method', 'amount', 'cashTendered', 'reference']);
  if (method !== 'CASH' && method !== 'CARD' && method !== 'BANK_TRANSFER')
    throw new BadRequestException('Choose a supported payment method');
  const amount = positiveMoney(value);
  if (method === 'CASH') {
    if (reference !== undefined)
      throw new BadRequestException('Cash uses a tendered amount');
    return {
      method,
      amount,
      cashTendered: cashTendered === undefined ? amount : money(cashTendered),
      reference: null,
    };
  }
  if (
    cashTendered !== undefined ||
    typeof reference !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._/-]{4,39}$/.test(reference) ||
    /\d{13,}/.test(reference.replace(/[._/-]/g, ''))
  ) {
    throw new BadRequestException(
      'Enter a terminal or bank transaction reference of 5 to 40 characters',
    );
  }
  return { method, amount, cashTendered: null, reference };
}

export function readSalePost(input: unknown) {
  const data = body(input, [
    'requestId',
    'revision',
    'payments',
    'advance',
    'voucher',
    'points',
    'redemption',
    'materials',
    'taxPolicyId',
  ]);
  if (!Array.isArray(data.payments) || data.payments.length > 3)
    throw new BadRequestException('Enter up to three payment methods');
  const payments: (
    | ReturnType<typeof payment>
    | {
        method: 'ADVANCE' | 'VOUCHER' | 'POINTS';
        amount: string;
        reference: string;
        cashTendered: null;
      }
  )[] = data.payments
    .map(payment)
    .sort((a, b) => a.method.localeCompare(b.method));
  let redemption:
    { passId: string; lineId: string; bonus: boolean } | undefined;
  if (data.redemption !== undefined) {
    const r = body(data.redemption, ['passId', 'lineId', 'bonus']);
    if (typeof r.bonus !== 'boolean' || data.advance !== undefined)
      throw new BadRequestException('Check package selection');
    redemption = {
      passId: checkoutId(r.passId),
      lineId: checkoutId(r.lineId),
      bonus: r.bonus,
    };
  }
  if (data.advance !== undefined) {
    const amount = money(data.advance);
    if (amount === '0.00')
      throw new BadRequestException('Use a positive advance');
    payments.push({
      method: 'ADVANCE',
      amount,
      reference: 'ADVANCE',
      cashTendered: null,
    });
  }
  let voucherDigest: string | undefined;
  if (data.voucher !== undefined) {
    const { code, amount } = body(data.voucher, ['code', 'amount']);
    if (typeof code !== 'string' || !/^[A-Fa-f0-9]{32}$/.test(code))
      throw new BadRequestException('Invalid voucher');
    voucherDigest = createHash('sha256')
      .update(code.toUpperCase())
      .digest('hex');
    payments.push({
      method: 'VOUCHER',
      reference: 'VOUCHER',
      amount: positiveMoney(amount),
      cashTendered: null,
    });
  }
  if (data.points !== undefined) {
    if (
      typeof data.points !== 'string' ||
      !/^[1-9][0-9]{0,13}$/.test(data.points)
    )
      throw new BadRequestException('Use whole points');
    const digits = data.points.padStart(3, '0');
    payments.push({
      method: 'POINTS',
      reference: 'POINTS',
      amount: digits.slice(0, -2) + '.' + digits.slice(-2),
      cashTendered: null,
    });
  }
  if (new Set(payments.map(({ method }) => method)).size !== payments.length)
    throw new BadRequestException('Enter one amount per payment method');
  return {
    requestId: checkoutId(data.requestId),
    revision: revision(data.revision),
    payments,
    ...(voucherDigest ? { voucherDigest } : {}),
    ...(redemption ? { redemption } : {}),
    ...(data.materials === undefined
      ? {}
      : { materials: overrides(data.materials) }),
    ...(data.taxPolicyId == null
      ? {}
      : { taxPolicyId: checkoutId(data.taxPolicyId) }),
  };
}

export function readDiscount(input: unknown, remove = false) {
  const fields = body(
    input,
    remove ? ['revision', 'reason'] : ['revision', 'reason', 'kind', 'value'],
  );
  const reason = typeof fields.reason === 'string' ? fields.reason.trim() : '';
  if (
    [...reason].length < 3 ||
    [...reason].length > 250 ||
    /[\p{Cc}\p{Cs}]/u.test(String(fields.reason))
  )
    throw new BadRequestException({
      code: 'discount_reason',
      message: 'Enter a reason of 3 to 250 characters',
    });
  const common = { revision: revision(fields.revision), reason };
  if (remove) return { ...common, discount: null };
  const { kind, value } = fields;
  if (
    (kind !== 'FIXED_AMOUNT' && kind !== 'PERCENTAGE') ||
    typeof value !== 'string' ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(value) ||
    !/[1-9]/.test(value)
  )
    throw new BadRequestException({
      code: 'discount_value',
      message: 'Enter a positive discount with up to two decimal places',
    });
  return { ...common, discount: { kind, value } as const };
}

export function readPricePage(input: unknown) {
  return readDraftList(body(input, ['page'])).page;
}
