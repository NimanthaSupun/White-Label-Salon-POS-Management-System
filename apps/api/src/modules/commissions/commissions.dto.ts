import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { parseSalonDate, salonClock, salonInstant } from '../schedule-clock';

function invalid(): never {
  throw new BadRequestException('Invalid commission fields');
}
function fields(data: unknown, keys: string[]) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).some((key) => !keys.includes(key))
  )
    invalid();
  return data as Record<string, unknown>;
}
function uuid(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  )
    invalid();
  return value.toLowerCase();
}
export function readRule(input: unknown) {
  const { requestId, channel, target, method, rate, effectiveDate, version } =
    fields(input, [
      'requestId',
      'channel',
      'target',
      'method',
      'rate',
      'effectiveDate',
      'version',
    ]);
  if (
    (channel !== 'SERVICE' && channel !== 'RETAIL') ||
    typeof target !== 'string' ||
    (method !== 'PERCENT' && method !== 'FIXED' && method !== 'DISABLED') ||
    typeof rate !== 'string' ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 0
  )
    invalid();
  if (
    method === 'PERCENT'
      ? !/^\d{1,3}(\.\d{1,4})?$/.test(rate) || new Prisma.Decimal(rate).gt(100)
      : !/^\d{1,12}(\.\d{1,2})?$/.test(rate)
  )
    invalid();
  if (method === 'DISABLED' && !new Prisma.Decimal(rate).isZero()) invalid();
  const date = parseSalonDate(effectiveDate);
  if (!date) invalid();
  const [scope, key, ...extra] = target.split(':');
  if (
    extra.length ||
    (scope === 'DEFAULT'
      ? key !== undefined
      : !['STAFF', 'ITEM', 'CATEGORY', 'GRADE'].includes(scope))
  )
    invalid();
  const id = scope === 'DEFAULT' ? undefined : uuid(key);
  return {
    id: uuid(requestId),
    channel,
    target: id ? scope + ':' + id : scope,
    method,
    rate: new Prisma.Decimal(rate).toString(),
    date,
    version,
  };
}
export function readPeriod(input: unknown, own = false) {
  const data = fields(
    input,
    own ? ['from', 'to'] : ['from', 'to', 'page', 'staffId'],
  );
  const today = salonClock().date;
  const start = new Date(today);
  start.setUTCDate(1);
  const from = data.from === undefined ? start : parseSalonDate(data.from);
  const to = data.to === undefined ? today : parseSalonDate(data.to);
  if (!from || !to || from > to || to.getUTCFullYear() > 9998) invalid();
  const page = data.page ?? '1';
  if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) invalid();
  return {
    page: Number(page),
    staffId: data.staffId === undefined ? undefined : uuid(data.staffId),
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    occurredAt: { gte: salonInstant(from, 0), lt: salonInstant(to, 1440) },
  };
}

export function readReportPeriod(input: unknown) {
  const { cutoff, ...query } = fields(input, [
    'from',
    'to',
    'staffId',
    'page',
    'cutoff',
  ]);
  const period = readPeriod(query);
  const now = new Date();
  const at =
    cutoff === undefined
      ? now
      : new Date(typeof cutoff === 'string' ? cutoff : NaN);
  if (
    !Number.isFinite(+at) ||
    at > now ||
    (cutoff !== undefined && at.toISOString() !== cutoff)
  )
    invalid();
  return {
    ...period,
    cutoff: at,
    occurredAt: {
      ...period.occurredAt,
      lt: new Date(Math.min(+period.occurredAt.lt, +at + 1)),
    },
  };
}
