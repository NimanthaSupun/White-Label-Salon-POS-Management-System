import { ConflictException } from '@nestjs/common';

export const pageSize = 20;
export const currency = 'LKR';

export function paginated<T>(rows: T[], page: number) {
  return {
    items: rows.slice(0, pageSize),
    hasNext: rows.length > pageSize,
    page,
  };
}

export function conflict(code: string, message: string) {
  return new ConflictException({ code, message });
}

export function nextRevision(updatedAt: Date, revision: string) {
  if (updatedAt.toISOString() !== revision)
    throw conflict('catalog_stale', 'This entry changed. Reload before saving');
  return new Date(Math.max(Date.now(), updatedAt.getTime() + 1));
}
