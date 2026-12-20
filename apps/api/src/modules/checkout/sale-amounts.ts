import {
  type DiscountKind,
  type Sale,
  type SaleLine,
  Prisma,
} from '../../generated/prisma/client';

export const maxLines = 50;
export const maxSubtotal = new Prisma.Decimal('999999999999.99');
const fullPercentage = 10_000n;

export type LineValue = {
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal | null;
};

export function lineAmount(line: LineValue) {
  return (
    line.unitPrice
      ?.times(line.quantity)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) ?? null
  );
}

export function subtotal(lines: LineValue[]) {
  return lines.reduce(
    (value, line) => value.plus(lineAmount(line) ?? 0),
    new Prisma.Decimal(0),
  );
}

export function saleNumber(value: bigint | null) {
  return value === null ? null : `POS-${value.toString().padStart(6, '0')}`;
}

export type Discount = { kind: DiscountKind; value: string };
export type PricingLine = LineValue & {
  id: string;
  itemDiscount: Discount | null;
};

export class PricingError extends Error {
  readonly name = 'PricingError';

  constructor(
    readonly code:
      | 'checkout_line_limit'
      | 'checkout_line'
      | 'checkout_total'
      | 'checkout_incomplete'
      | 'discount_value'
      | 'discount_base'
      | 'discount_cap'
      | 'discount_payable',
  ) {
    super(code);
  }
}

function money(cents: bigint) {
  return new Prisma.Decimal(cents.toString()).div(100);
}

function grossCents(line: LineValue) {
  const { quantity, unitPrice } = line;
  if (
    !quantity.isFinite() ||
    quantity.lte(0) ||
    quantity.gt('999.999') ||
    quantity.dp() > 3 ||
    (unitPrice !== null &&
      (!unitPrice.isFinite() ||
        unitPrice.lt(0) ||
        unitPrice.gt(maxSubtotal) ||
        unitPrice.dp() > 2))
  )
    throw new PricingError('checkout_line');
  const gross = lineAmount(line);
  return gross === null ? null : BigInt(gross.times(100).toFixed(0));
}

function discountCents(base: bigint, discount: Discount | null) {
  if (discount === null) return 0n;
  const { kind, value } = discount;
  if (
    (kind !== 'FIXED_AMOUNT' && kind !== 'PERCENTAGE') ||
    typeof value !== 'string' ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(value)
  )
    throw new PricingError('discount_value');

  // Two digits represent cents for a fixed amount and basis points for a rate.
  const [whole, fraction = ''] = value.split('.');
  const units = BigInt(whole + fraction.padEnd(2, '0'));
  if (units === 0n || (kind === 'PERCENTAGE' && units > fullPercentage))
    throw new PricingError('discount_value');
  if (base === 0n || (kind === 'FIXED_AMOUNT' && units > base))
    throw new PricingError('discount_base');
  if (kind === 'FIXED_AMOUNT') return units;

  // For positive values, adding half the divisor before truncating rounds half up.
  const amount = (base * units + fullPercentage / 2n) / fullPercentage;
  if (amount === 0n) throw new PricingError('discount_value');
  return amount;
}

function allocateBill(
  lines: readonly { id: string; base: bigint }[],
  totalBase: bigint,
  discount: bigint,
) {
  if (discount === 0n) return lines.map(() => 0n);
  let remaining = discount;
  const shares = lines.map(({ id, base }) => {
    const numerator = base * discount;
    const amount = numerator / totalBase;
    remaining -= amount;
    return { id, amount, remainder: numerator % totalBase };
  });

  // Sort a copy so equal remainders use persisted IDs without changing cart order.
  const ranked = shares
    .filter((share) => share.remainder > 0n)
    .sort((a, b) => {
      if (a.remainder !== b.remainder)
        return a.remainder > b.remainder ? -1 : 1;
      return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
    });
  for (const share of ranked) {
    if (remaining === 0n) break;
    share.amount += 1n;
    remaining -= 1n;
  }
  return shares.map((share) => share.amount);
}

/** Price a draft from saved lines. The optional ceiling is a server policy. */
export function calculateSaleAmounts(
  lines: readonly PricingLine[],
  billDiscount: Discount | null,
  capBasisPoints = fullPercentage,
) {
  if (capBasisPoints < 0n || capBasisPoints > fullPercentage)
    throw new PricingError('discount_cap');
  if (lines.length > maxLines) throw new PricingError('checkout_line_limit');
  const ids = new Set(lines.map((line) => line.id));
  if (ids.size !== lines.length || ids.has(''))
    throw new PricingError('checkout_line');

  const hasDiscount =
    billDiscount !== null || lines.some((line) => line.itemDiscount !== null);
  const unpriced = lines.filter((line) => line.unitPrice === null).length;
  const incomplete = !lines.length || unpriced > 0;
  if (incomplete && hasDiscount) throw new PricingError('checkout_incomplete');

  let grossTotal = 0n;
  let itemTotal = 0n;
  const items = lines.map((line) => {
    const gross = grossCents(line);
    const item = discountCents(gross ?? 0n, line.itemDiscount);
    grossTotal += gross ?? 0n;
    itemTotal += item;
    return { id: line.id, gross, item, base: (gross ?? 0n) - item };
  });
  const grossSubtotal = money(grossTotal);
  if (grossSubtotal.gt(maxSubtotal)) throw new PricingError('checkout_total');

  const base = grossTotal - itemTotal;
  const bill = discountCents(base, billDiscount);
  const savings = itemTotal + bill;
  const payable = grossTotal - savings;
  if (hasDiscount && payable <= 0n) throw new PricingError('discount_payable');
  if (savings * fullPercentage > grossTotal * capBasisPoints)
    throw new PricingError('discount_cap');

  const allocations = allocateBill(items, base, bill);
  let netTotal = 0n;
  const pricedLines = items.map(({ id, gross, item, base }, index) => {
    const share = allocations[index];
    if ((item + share) * fullPercentage > (gross ?? 0n) * capBasisPoints)
      throw new PricingError('discount_cap');
    const net = base - share;
    netTotal += net;
    return {
      id,
      grossAmount: gross === null ? null : money(gross),
      itemDiscountAmount: money(item),
      allocatedBillDiscount: money(share),
      netAmount: gross === null ? null : money(net),
    };
  });
  if (netTotal !== payable)
    throw new Error('Bill allocation did not reconcile');
  return {
    lines: pricedLines,
    unpriced,
    hasDiscount,
    grossSubtotal,
    itemDiscountTotal: money(itemTotal),
    billDiscountAmount: money(bill),
    totalDiscount: money(savings),
    payable: incomplete ? null : money(payable),
  };
}

export function billInput(
  draft: Pick<Sale, 'billDiscountKind' | 'billDiscountValue'>,
) {
  return draft.billDiscountKind && draft.billDiscountValue
    ? {
        kind: draft.billDiscountKind,
        value: draft.billDiscountValue.toFixed(2),
      }
    : null;
}

export function itemInput(
  line: Pick<SaleLine, 'itemDiscountKind' | 'itemDiscountValue'>,
) {
  return line.itemDiscountKind && line.itemDiscountValue
    ? { kind: line.itemDiscountKind, value: line.itemDiscountValue.toFixed(2) }
    : null;
}
