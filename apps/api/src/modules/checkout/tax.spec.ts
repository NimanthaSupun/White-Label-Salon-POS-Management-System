import { Prisma } from '../../generated/prisma/client';
import { calculateTax } from './tax';
const policy = {
  id: 'p',
  mode: 'EXCLUSIVE',
  rate: new Prisma.Decimal('12.5'),
  effectiveAt: new Date(),
  basis: 'AFTER_DISCOUNTS_V1',
  classifications: {
    'service:a': 'TAXABLE',
    'service:b': 'EXEMPT',
    'product:c': 'NON_TAXABLE',
  },
};
function line(amount: string, serviceId: string | null = 'a') {
  return {
    serviceId,
    productId: serviceId ? null : 'c',
    netAmount: new Prisma.Decimal(amount),
  };
}
describe('Development tax examples', () => {
  it('rounds each line half up, preserving exempt and non-taxable classifications', () => {
    const result = calculateTax(policy, [
      line('0.04'),
      line('0.04'),
      line('100', 'b'),
      line('100', null),
    ]);
    expect(result.total.toFixed(2)).toBe('200.10');
    expect(result.taxAmount.toFixed(2)).toBe('0.02');
    expect(result.snapshots.map((l) => l.taxClass)).toEqual([
      'TAXABLE',
      'TAXABLE',
      'EXEMPT',
      'NON_TAXABLE',
    ]);
  });
  it('extracts included amounts only once', () => {
    const result = calculateTax({ ...policy, mode: 'INCLUSIVE' }, [
      line('112.50'),
    ]);
    expect(result.total.toFixed(2)).toBe('112.50');
    expect(result.taxAmount.toFixed(2)).toBe('12.50');
  });
  it('blocks unclassified items and overflow, and defaults to NONE', () => {
    expect(calculateTax(policy, [line('12', 'new')]).issue).toBe(
      'tax_classification',
    );
    expect(calculateTax(policy, [line('999999999999.99')]).issue).toBe(
      'checkout_total',
    );
    expect(calculateTax(null, [line('12')]).total.toString()).toBe('12');
  });
  it('fails closed outside development or test', () => {
    const env = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      expect(calculateTax(policy, [line('12')]).issue).toBe('tax_disabled');
    } finally {
      process.env.NODE_ENV = env;
    }
  });
});
