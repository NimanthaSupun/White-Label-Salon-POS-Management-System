import { BadRequestException } from '@nestjs/common';
import { ServicePriceMode } from '../../generated/prisma/client';

type CategoryFields = { name: string; sortOrder: number; active: boolean };
type ServiceFields = {
  categoryId: string;
  code: string;
  name: string;
  durationMinutes: number;
  priceMode: ServicePriceMode;
  basePrice: string;
  active: boolean;
};

const categoryKeys = ['name', 'sortOrder', 'active'];
const productCategoryKeys = ['name', 'active'];
const productKeys = [
  'categoryId',
  'sku',
  'barcode',
  'name',
  'unit',
  'sellingPrice',
  'reorderLevel',
  'active',
];
const serviceKeys = [
  'categoryId',
  'code',
  'name',
  'durationMinutes',
  'priceMode',
  'basePrice',
  'active',
];
const controls = /[\p{Cc}\p{Cs}]/u;

function readBody(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  )
    throw new BadRequestException('Invalid catalog fields');
  return input as Record<string, unknown>;
}

function text(value: unknown, label: string, limit: number) {
  if (
    typeof value !== 'string' ||
    controls.test(value) ||
    [...value.trim()].length > limit
  )
    throw new BadRequestException(
      `Enter ${label} of up to ${limit} characters`,
    );
  return value.trim();
}

function requiredText(value: unknown, label: string, limit: number) {
  const result = text(value, label, limit);
  if (!result) throw new BadRequestException(`Enter ${label}`);
  return result;
}

function integer(value: unknown, label: string, minimum: number) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < minimum ||
    value > 2_147_483_647
  )
    throw new BadRequestException(
      `Enter ${label} as a whole number of at least ${minimum}`,
    );
  return value;
}

function activeFlag(value: unknown) {
  if (typeof value !== 'boolean')
    throw new BadRequestException('Choose an active or inactive status');
  return value;
}

function categoryFields(body: Record<string, unknown>): CategoryFields {
  return {
    name: requiredText(body.name, 'a category name', 100),
    sortOrder: integer(body.sortOrder, 'the sort order', 0),
    active: activeFlag(body.active),
  };
}

function serviceFields(body: Record<string, unknown>): ServiceFields {
  const { priceMode, basePrice } = body;
  if (
    priceMode !== ServicePriceMode.FIXED &&
    priceMode !== ServicePriceMode.VARIABLE
  )
    throw new BadRequestException('Choose fixed or variable pricing');
  if (
    typeof basePrice !== 'string' ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(basePrice.trim())
  )
    throw new BadRequestException(
      'Enter a nonnegative price with up to two decimal places',
    );
  return {
    categoryId: parseCatalogId(body.categoryId),
    code: requiredText(body.code, 'a service code', 40),
    name: requiredText(body.name, 'a service name', 160),
    durationMinutes: integer(body.durationMinutes, 'the duration', 1),
    priceMode,
    basePrice: basePrice.trim(),
    active: activeFlag(body.active),
  };
}

function revision(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    throw new BadRequestException('Reload the catalog entry before saving');
  return value;
}

export function parseCategoryCreate(input: unknown) {
  return categoryFields({
    sortOrder: 0,
    active: true,
    ...readBody(input, categoryKeys),
  });
}

export function parseCategoryUpdate(input: unknown) {
  const body = readBody(input, [...categoryKeys, 'revision']);
  return { fields: categoryFields(body), revision: revision(body.revision) };
}

export function parseServiceCreate(input: unknown) {
  return serviceFields({
    priceMode: ServicePriceMode.FIXED,
    active: true,
    ...readBody(input, serviceKeys),
  });
}

export function parseServiceUpdate(input: unknown) {
  const body = readBody(input, [...serviceKeys, 'revision']);
  return { fields: serviceFields(body), revision: revision(body.revision) };
}

function productCategoryFields(body: Record<string, unknown>) {
  return {
    name: requiredText(body.name, 'a category name', 100),
    active: activeFlag(body.active),
  };
}

function productFields(body: Record<string, unknown>) {
  const { categoryId, barcode, sellingPrice, reorderLevel } = body;
  if (
    typeof sellingPrice !== 'string' ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(sellingPrice.trim())
  )
    throw new BadRequestException(
      'Enter a nonnegative selling price with up to two decimal places',
    );
  if (
    typeof reorderLevel !== 'string' ||
    !/^\d{1,11}(?:\.\d{1,3})?$/.test(reorderLevel.trim())
  )
    throw new BadRequestException(
      'Enter a nonnegative reorder level with up to three decimal places',
    );
  return {
    categoryId:
      categoryId == null || categoryId === ''
        ? null
        : parseCatalogId(categoryId),
    sku: requiredText(body.sku, 'a SKU', 48),
    barcode: barcode == null ? null : text(barcode, 'a barcode', 64) || null,
    name: requiredText(body.name, 'a product name', 160),
    unit: requiredText(body.unit, 'a unit', 24),
    sellingPrice: sellingPrice.trim(),
    reorderLevel: reorderLevel.trim(),
    active: activeFlag(body.active),
  };
}

export function parseProductCategoryCreate(input: unknown) {
  return productCategoryFields({
    active: true,
    ...readBody(input, productCategoryKeys),
  });
}

export function parseProductCategoryUpdate(input: unknown) {
  const body = readBody(input, [...productCategoryKeys, 'revision']);
  return {
    fields: productCategoryFields(body),
    revision: revision(body.revision),
  };
}

export function parseProductCreate(input: unknown) {
  return productFields({
    active: true,
    reorderLevel: '0',
    ...readBody(input, productKeys),
  });
}

export function parseProductUpdate(input: unknown) {
  const body = readBody(input, [...productKeys, 'revision']);
  return { fields: productFields(body), revision: revision(body.revision) };
}

export function parseCatalogId(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  )
    throw new BadRequestException('Choose a valid catalog entry');
  return value;
}

export function parseCatalogQuery(query: Record<string, unknown>) {
  const { q = '', status = 'active', page = '1' } = query;
  if (
    (status !== 'active' && status !== 'inactive') ||
    typeof page !== 'string' ||
    !/^[1-9]\d{0,5}$/.test(page)
  )
    throw new BadRequestException('Invalid catalog filters');
  return {
    active: status === 'active',
    search: text(q, 'a search term', 80).replace(/[\\%_]/g, '\\$&'),
    page: Number(page),
  };
}
