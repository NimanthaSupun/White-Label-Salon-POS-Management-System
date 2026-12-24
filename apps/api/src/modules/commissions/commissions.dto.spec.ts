import { readPeriod, readRule } from './commissions.dto';

const input = {
  requestId: '11111111-1111-4111-8111-111111111111',
  version: 0,
  channel: 'SERVICE',
  target: 'DEFAULT',
  method: 'PERCENT',
  rate: '12.5000',
  effectiveDate: '2027-01-01',
};
describe('Commission input', () => {
  it('includes the full last date in Sri Lanka time', () => {
    const { occurredAt } = readPeriod({ from: '2026-12-30', to: '2026-12-31' });
    expect(occurredAt.gte.toISOString()).toBe('2026-12-29T18:30:00.000Z');
    expect(occurredAt.lt.toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });
  it('rejects impossible dates, reversed periods and stylist filters', () => {
    expect(() => readPeriod({ from: '2027-02-29' })).toThrow();
    expect(() =>
      readPeriod({ from: '2026-12-30', to: '2026-12-01' }),
    ).toThrow();
    expect(() => readPeriod({ page: '1' }, true)).toThrow();
    expect(() => readPeriod({ staffId: input.requestId }, true)).toThrow();
  });
  it('keeps an explicit zero distinct from disabling an override', () => {
    expect(readRule({ ...input, rate: '0' })).toMatchObject({
      method: 'PERCENT',
      rate: '0',
    });
    expect(readRule({ ...input, method: 'DISABLED', rate: '0' })).toMatchObject(
      { method: 'DISABLED', rate: '0' },
    );
    expect(() => readRule({ ...input, method: 'DISABLED' })).toThrow();
  });
  it.each([
    { rate: 5 },
    { rate: '-1' },
    { rate: '100.0001' },
    { method: 'FIXED', rate: '1.001' },
    { target: 'STAFF' },
    { target: 'DEFAULT:bad' },
    { staffId: input.requestId },
    { amount: '25' },
    { channel: 'BOTH' },
  ])('rejects %# malformed rule', (fields) => {
    expect(() => readRule({ ...input, ...fields })).toThrow();
  });
});
