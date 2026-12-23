import { Prisma } from '../../generated/prisma/client';

// Allocate cumulative integer cents so the final return exhausts every component.
export function portion(
  amount: Prisma.Decimal,
  units: Prisma.Decimal,
  total: Prisma.Decimal,
) {
  if (total.isZero()) return new Prisma.Decimal(0);
  const pennies = BigInt(amount.times(100).toFixed(0));
  const count = BigInt(units.times(1000).toFixed(0));
  const base = BigInt(total.times(1000).toFixed(0));
  return new Prisma.Decimal(
    ((pennies * count + base / 2n) / base).toString(),
  ).div(100);
}
export function eligibility(posted: Date, now: Date, days: number) {
  const day = (date: Date) =>
    Math.floor((date.getTime() + 330 * 60000) / 86400000);
  const elapsed = day(now) - day(posted);
  return { sameDay: elapsed === 0, inWindow: elapsed >= 0 && elapsed <= days };
}
