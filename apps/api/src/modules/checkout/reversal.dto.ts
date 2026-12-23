import { BadRequestException } from '@nestjs/common';
import { body, checkoutId } from './checkout.dto';

export function invalid(): never {
  throw new BadRequestException('Review correction fields');
}
function reason(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.trim().length < 3 ||
    value.trim().length > 250 ||
    /\p{Cc}/u.test(value)
  )
    invalid();
  return value.trim();
}
export function abandonment(input: unknown) {
  const data = body(input, ['requestId', 'reason', 'revision']);
  if (typeof data.revision !== 'string') invalid();
  return {
    requestId: checkoutId(data.requestId),
    reason: reason(data.reason),
    revision: data.revision,
  };
}
function selection(kind: unknown, items: unknown) {
  if (
    (kind !== 'REFUND' && kind !== 'VOID') ||
    !Array.isArray(items) ||
    !items.length ||
    items.length > 50
  )
    invalid();
  const ids = new Set<string>();
  const lines = items.map((item: unknown) => {
    const { lineId, quantity, disposition } = body(item, [
      'lineId',
      'quantity',
      'disposition',
    ]);
    const id = checkoutId(lineId);
    if (
      ids.has(id) ||
      typeof quantity !== 'string' ||
      !/^\d{1,3}(\.\d{1,3})?$/.test(quantity) ||
      !/[1-9]/.test(quantity) ||
      typeof disposition !== 'string' ||
      !['RESTOCK', 'DAMAGED', 'NOT_RETURNED', 'SERVICE'].includes(disposition)
    )
      invalid();
    ids.add(id);
    return { lineId: id, quantity, disposition };
  });
  return { kind, lines };
}
export function preview(input: unknown) {
  const data = body(input, ['kind', 'lines']);
  return selection(data.kind, data.lines);
}
export function reversal(input: unknown) {
  const data = body(input, [
    'kind',
    'lines',
    'reason',
    'confirmed',
    'requestId',
    'revision',
    'payments',
  ]);
  if (
    data.confirmed !== true ||
    typeof data.revision !== 'string' ||
    !Array.isArray(data.payments) ||
    data.payments.length > 3
  )
    invalid();
  const payments = data.payments.map((entry: unknown) => {
    const { paymentId, amount, reference } = body(entry, [
      'paymentId',
      'amount',
      'reference',
    ]);
    return { paymentId: checkoutId(paymentId), amount, reference };
  });
  return {
    ...selection(data.kind, data.lines),
    requestId: checkoutId(data.requestId),
    reason: reason(data.reason),
    revision: data.revision,
    payments,
  };
}
