import { Prisma } from '../../generated/prisma/client';
import {
  calculateSaleAmounts,
  type Discount,
  type PricingLine,
  PricingError,
  subtotal,
} from './sale-amounts';

const fixed = (value: string): Discount => ({ kind: 'FIXED_AMOUNT', value });
const percent = (value: string): Discount => ({ kind: 'PERCENTAGE', value });

function line(
  id: string,
  price: string | null,
  itemDiscount: Discount | null = null,
  quantity = '1',
): PricingLine {
  return {
    id,
    quantity: new Prisma.Decimal(quantity),
    unitPrice: price === null ? null : new Prisma.Decimal(price),
    itemDiscount,
  };
}

function expectPricingError(action: () => unknown, code: PricingError['code']) {
  expect(action).toThrow(new PricingError(code));
}

describe('Checkout discount amounts', () => {
  it('stacks item and bill savings on the approved haircut and shampoo example', () => {
    const result = calculateSaleAmounts(
      [
        line('haircut', '2500', percent('10')),
        line('shampoo', '1200', fixed('100')),
      ],
      percent('5'),
    );
    expect(result.hasDiscount).toBe(true);
    expect(result.grossSubtotal.toFixed(2)).toBe('3700.00');
    expect(result.itemDiscountTotal.toFixed(2)).toBe('350.00');
    expect(result.billDiscountAmount.toFixed(2)).toBe('167.50');
    expect(result.totalDiscount.toFixed(2)).toBe('517.50');
    expect(result.payable?.toFixed(2)).toBe('3182.50');
    expect(
      result.lines.map((item) => [
        item.itemDiscountAmount.toFixed(2),
        item.allocatedBillDiscount.toFixed(2),
        item.netAmount?.toFixed(2),
      ]),
    ).toEqual([
      ['250.00', '112.50', '2137.50'],
      ['100.00', '55.00', '1045.00'],
    ]);
  });

  it('applies fixed savings once to the extended line, then reprices quantity changes', () => {
    const product = line('a', '7.50', fixed('10'), '3');
    const result = calculateSaleAmounts([product], null);
    expect(result.payable?.toFixed(2)).toBe('12.50');
    expect(product.unitPrice?.toFixed(2)).toBe('7.50');
    expectPricingError(
      () =>
        calculateSaleAmounts(
          [{ ...product, quantity: new Prisma.Decimal(1) }],
          null,
        ),
      'discount_base',
    );
    expect(
      calculateSaleAmounts(
        [{ ...product, itemDiscount: null }],
        null,
      ).payable?.toFixed(2),
    ).toBe('22.50');
  });

  it('rounds half up separately at gross, item and bill boundaries', () => {
    // 2.01 × 0.5 = 1.005 -> 1.01, less 50% = 0.50, less 1% = 0.49.
    const result = calculateSaleAmounts(
      [line('a', '2.01', percent('50'), '0.5')],
      percent('1'),
    );
    expect(result.grossSubtotal.toFixed(2)).toBe('1.01');
    expect(result.itemDiscountTotal.toFixed(2)).toBe('0.51');
    expect(result.billDiscountAmount.toFixed(2)).toBe('0.01');
    expect(result.payable?.toFixed(2)).toBe('0.49');
  });

  it('preserves original subtotals, zero balances and incomplete drafts', () => {
    const original = [line('a', '23.45', null, '0.123'), line('b', '5')];
    const result = calculateSaleAmounts(original, null);
    expect(result.payable?.eq(subtotal(original))).toBe(true);
    expect(result.hasDiscount).toBe(false);
    expect(result.totalDiscount.isZero()).toBe(true);
    expect(
      calculateSaleAmounts([line('free', '0')], null).payable?.isZero(),
    ).toBe(true);
    expect(calculateSaleAmounts([], null).payable).toBeNull();
    const draft = calculateSaleAmounts(
      [...original, line('variable', null)],
      null,
    );
    expect(draft.payable).toBeNull();
    expect(draft.unpriced).toBe(1);
    expect(draft.grossSubtotal.eq(subtotal(original))).toBe(true);
    expect(draft.lines[2]).toMatchObject({
      grossAmount: null,
      netAmount: null,
    });
  });

  it('keeps zero and fully discounted lines out of bill allocation', () => {
    const result = calculateSaleAmounts(
      [line('a', '0'), line('b', '100', percent('100')), line('c', '0.02')],
      fixed('0.01'),
    );
    expect(result.lines.map((l) => l.allocatedBillDiscount.toFixed(2))).toEqual(
      ['0.00', '0.00', '0.01'],
    );
    expect(result.payable?.toFixed(2)).toBe('0.01');
  });

  it('breaks equal remainders by ascending ID without changing the input order', () => {
    const lines = ['c', 'a', 'b'].map((id) => line(id, '1'));
    const result = calculateSaleAmounts(lines, fixed('1'));
    expect(
      result.lines.map((l) => [
        l.id,
        l.allocatedBillDiscount.toFixed(2),
        l.netAmount?.toFixed(2),
      ]),
    ).toEqual([
      ['c', '0.33', '0.67'],
      ['a', '0.34', '0.66'],
      ['b', '0.33', '0.67'],
    ]);
    expect(lines.map((l) => l.id)).toEqual(['c', 'a', 'b']);
    expect(result.payable?.toFixed(2)).toBe('2.00');
  });

  it('allocates multiple residual cents by remainder before ID', () => {
    const lines = ['1', '4', '5'].map((price) => line(price, price));
    // 7 cents × (0.1, 0.4, 0.5) gives (0.7, 2.8, 3.5) cents.
    const result = calculateSaleAmounts(lines, fixed('0.07'));
    expect(result.lines.map((l) => l.allocatedBillDiscount.toFixed(2))).toEqual(
      ['0.01', '0.03', '0.03'],
    );
  });

  it('keeps full precision at the numeric(14,2) ceiling', () => {
    const lines = [line('a', '500000000000'), line('b', '499999999999.99')];
    const result = calculateSaleAmounts(lines, fixed('987654321234.56'));
    expect(result.grossSubtotal.toFixed(2)).toBe('999999999999.99');
    expect(result.payable?.toFixed(2)).toBe('12345678765.43');
    expect(result.lines.map((l) => l.allocatedBillDiscount.toFixed(2))).toEqual(
      ['493827160617.28', '493827160617.28'],
    );
    expectPricingError(
      () => calculateSaleAmounts([...lines, line('c', '0.01')], null),
      'checkout_total',
    );
  });

  it('accepts exactly 50 lines and rejects additional or duplicate lines', () => {
    const lines = Array.from({ length: 50 }, (_, i) => line(String(i), '1'));
    expect(
      calculateSaleAmounts(lines, percent('0.01')).payable?.toFixed(2),
    ).toBe('49.99');
    expectPricingError(
      () => calculateSaleAmounts([...lines, line('extra', '1')], null),
      'checkout_line_limit',
    );
    expectPricingError(
      () => calculateSaleAmounts([lines[0], lines[0]], null),
      'checkout_line',
    );
  });

  it('checks the effective combined cap on actual savings without rounding the rate', () => {
    const lines = [line('a', '100', percent('15'))];
    expectPricingError(
      () => calculateSaleAmounts(lines, percent('10'), 2000n),
      'discount_cap',
    );
    expect(
      calculateSaleAmounts(lines, percent('10'), 2350n).payable?.toFixed(2),
    ).toBe('76.50');
    expectPricingError(
      () => calculateSaleAmounts([line('a', '1000')], fixed('200.01'), 2000n),
      'discount_cap',
    );
  });

  it('rejects an allocated cent that breaches a line cap even when the bill passes', () => {
    const lines = [line('a', '0.01'), line('b', '0.01')];
    expectPricingError(
      () => calculateSaleAmounts(lines, fixed('0.01'), 5000n),
      'discount_cap',
    );
  });

  it.each([-1n, 10001n])(
    'rejects an invalid server ceiling of %s basis points',
    (cap) => {
      expectPricingError(
        () => calculateSaleAmounts([line('a', '1')], null, cap),
        'discount_cap',
      );
    },
  );

  it.each([
    '',
    '0',
    '0.00',
    '-1',
    '1.234',
    '001.001',
    '1e2',
    'NaN',
    'Infinity',
    ' 1',
    '1.',
    '1000000000000',
  ])('rejects invalid fixed and percentage inputs %p', (value) => {
    expectPricingError(
      () => calculateSaleAmounts([line('a', '10', fixed(value))], null),
      'discount_value',
    );
    expectPricingError(
      () => calculateSaleAmounts([line('a', '10')], percent(value)),
      'discount_value',
    );
  });

  it.each([
    line('a', 'NaN'),
    line('a', '-1'),
    line('a', '1.001'),
    line('a', '1000000000000'),
    line('a', '1', null, '1000'),
    line('a', '1', null, '0.0001'),
    line('a', '1', null, '0'),
    line('a', '1', null, 'Infinity'),
  ])('rejects invalid saved quantities or prices (case %#)', (invalid) => {
    expectPricingError(
      () => calculateSaleAmounts([invalid], null),
      'checkout_line',
    );
  });

  it('rejects invalid percentages, over-base amounts and discounts rounded to zero', () => {
    const lines = [line('a', '10', fixed('8'))];
    expectPricingError(
      () => calculateSaleAmounts(lines, fixed('2.01')),
      'discount_base',
    );
    expectPricingError(
      () => calculateSaleAmounts(lines, percent('100.01')),
      'discount_value',
    );
    expectPricingError(
      () => calculateSaleAmounts(lines, percent('0.01')),
      'discount_value',
    );
    expectPricingError(
      () => calculateSaleAmounts([line('a', '0', fixed('1'))], null),
      'discount_base',
    );
    expectPricingError(
      () => calculateSaleAmounts([line('a', '1', fixed('1'))], fixed('1')),
      'discount_base',
    );
  });

  it('rejects discounts on empty or partly priced carts and zero discounted payable', () => {
    expectPricingError(
      () => calculateSaleAmounts([], fixed('1')),
      'checkout_incomplete',
    );
    expectPricingError(
      () =>
        calculateSaleAmounts(
          [line('a', '3', fixed('1')), line('b', null)],
          null,
        ),
      'checkout_incomplete',
    );
    expectPricingError(
      () => calculateSaleAmounts([line('a', '10', percent('100'))], null),
      'discount_payable',
    );
    expectPricingError(
      () => calculateSaleAmounts([line('a', '10')], fixed('10')),
      'discount_payable',
    );
  });

  it('reconciles 100 seeded carts with identical allocations in reverse order', () => {
    let seed = 20261219;
    function next(limit: number) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % limit;
    }
    for (let trial = 0; trial < 100; trial++) {
      const lines = Array.from({ length: 1 + next(50) }, (_, i) =>
        line(
          String(i),
          String(100 + next(10000)),
          i % 2 ? percent('12.75') : fixed('1.25'),
          '0.' + String(100 + next(900)),
        ),
      );
      const bill = trial % 2 ? percent('7.45') : fixed('3.01');
      const result = calculateSaleAmounts(lines, bill);
      const reversed = calculateSaleAmounts([...lines].reverse(), bill);
      let allocated = new Prisma.Decimal(0);
      let net = new Prisma.Decimal(0);
      for (const [index, item] of result.lines.entries()) {
        const other = reversed.lines[lines.length - index - 1];
        if (!item.netAmount || !item.grossAmount)
          throw new Error('Expected priced lines');
        expect(item.allocatedBillDiscount.eq(other.allocatedBillDiscount)).toBe(
          true,
        );
        expect(item.netAmount.gte(0)).toBe(true);
        expect(
          item.netAmount
            .plus(item.itemDiscountAmount)
            .plus(item.allocatedBillDiscount)
            .eq(item.grossAmount),
        ).toBe(true);
        allocated = allocated.plus(item.allocatedBillDiscount);
        net = net.plus(item.netAmount);
      }
      expect(allocated.eq(result.billDiscountAmount)).toBe(true);
      expect(result.payable?.eq(net)).toBe(true);
      expect(net.plus(result.totalDiscount).eq(subtotal(lines))).toBe(true);
    }
  });
});
