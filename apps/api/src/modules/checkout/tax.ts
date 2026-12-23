import { Prisma, type TaxPolicy } from '../../generated/prisma/client';
import { maxSubtotal } from './sale-amounts';

export const classes = ['TAXABLE', 'EXEMPT', 'NON_TAXABLE'];
export function developmentTax() {
  return (
    process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test'
  );
}
export function currentPolicy(db: Prisma.TransactionClient, at = new Date()) {
  return db.taxPolicy.findFirst({
    where: { effectiveAt: { lte: at } },
    orderBy: { effectiveAt: 'desc' },
  });
}
type TaxLine = {
  serviceId: string | null;
  productId: string | null;
  netAmount: Prisma.Decimal | null;
};
// Keep guard digits for division near half cents without changing Prisma globally.
const TaxDecimal = Prisma.Decimal.clone({ precision: 36 });
const zero = new Prisma.Decimal(0);
export function calculateTax(policy: TaxPolicy | null, lines: TaxLine[]) {
  const mode = policy?.mode ?? 'NONE';
  const rate = policy?.rate ?? zero;
  const mapping = (policy?.classifications ?? {}) as Record<string, string>;
  let issue: string | null = null;
  let total = zero,
    taxAmount = zero;
  const snapshots = lines.map((line) => {
    const key = line.serviceId
      ? 'service:' + line.serviceId
      : 'product:' + line.productId;
    const taxClass = mapping[key] ?? null;
    if (mode !== 'NONE' && !classes.includes(taxClass))
      issue = 'tax_classification';
    const net = line.netAmount ?? zero;
    const tax =
      taxClass === 'TAXABLE' && mode !== 'NONE'
        ? new TaxDecimal(net)
            .mul(rate)
            .div(mode === 'INCLUSIVE' ? rate.plus(100) : 100)
            .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
        : zero;
    taxAmount = taxAmount.plus(tax);
    total = total.plus(net);
    return { taxClass, taxAmount: tax };
  });
  const taxAdded = mode === 'EXCLUSIVE' ? taxAmount : zero;
  total = total.plus(taxAdded);
  if (total.gt(maxSubtotal)) issue = 'checkout_total';
  if (mode !== 'NONE' && !developmentTax()) issue = 'tax_disabled';
  return { issue, total, taxAmount, taxAdded, snapshots };
}
