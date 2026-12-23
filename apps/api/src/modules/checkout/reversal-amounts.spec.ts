import { Prisma } from '../../generated/prisma/client';
import { portion, eligibility } from './reversal-amounts';
describe('Reversal arithmetic', () => {
  it('exhausts fractional quantities and cents deterministically', () => {
    const d = (n: string) => new Prisma.Decimal(n);
    const cumulative = ['0', '0.001', '0.002', '0.003'].map((q) =>
      portion(d('1'), d(q), d('0.003')),
    );
    expect(
      cumulative.slice(1).map((n, i) => n.minus(cumulative[i]).toFixed(2)),
    ).toEqual(['0.33', '0.34', '0.33']);
    expect(portion(d('999999999999.99'), d('0.5'), d('1')).toFixed(2)).toBe(
      '500000000000.00',
    );
  });
  it('uses Colombo calendar dates including the seventh day', () => {
    const posted = new Date('2026-12-01T18:29:59Z');
    expect(
      eligibility(posted, new Date('2026-12-01T18:30:00Z'), 7).sameDay,
    ).toBe(false);
    expect(
      eligibility(posted, new Date('2026-12-08T18:29:59Z'), 7).inWindow,
    ).toBe(true);
    expect(
      eligibility(posted, new Date('2026-12-08T18:30:00Z'), 7).inWindow,
    ).toBe(false);
  });
});
