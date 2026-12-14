import { Prisma } from '../../generated/prisma/client';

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
