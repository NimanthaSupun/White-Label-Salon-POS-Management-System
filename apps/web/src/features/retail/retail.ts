import { catalogError } from "@/features/catalog/catalog";

export const retailPath = "/workspace/retail";
export const retailDraftCookie = "retail_entry_draft";
export const retailEndpoints = {
  products: "catalog/products",
  categories: "catalog/product-categories",
} as const;
export type RetailKind = keyof typeof retailEndpoints;
export type ProductCategory = {
  id: string;
  name: string;
  active: boolean;
  revision: string;
};
export type RetailProduct = {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  sku: string;
  barcode: string | null;
  name: string;
  unit: string;
  sellingPrice: string;
  reorderLevel: string;
  active: boolean;
  revision: string;
};
export type ProductOptions = {
  categories: Pick<ProductCategory, "id" | "name" | "active">[];
  currency: string;
};
export type RetailDraft = {
  entry: string;
  values: Record<string, string>;
};

export function retailListPath(
  kind: RetailKind,
  status = "active",
  search = "",
  page = 1,
) {
  const query = new URLSearchParams();
  if (kind === "categories") query.set("view", kind);
  if (status === "inactive") query.set("status", status);
  if (search) query.set("q", search);
  if (page > 1) query.set("page", String(page));
  return query.size ? `${retailPath}?${query}` : retailPath;
}

const errors: Readonly<Record<string, string>> = {
  access: "Only the salon owner can edit the retail catalog.",
  fields:
    "Check the required fields. Prices use up to two decimal places and reorder levels use up to three.",
  retail_duplicate_category: "A product category already uses this name.",
  retail_duplicate_sku: "A product already uses this SKU.",
  retail_duplicate_barcode: "A product already uses this barcode.",
  retail_duplicate_product: "A product already uses this SKU or barcode.",
  retail_product_unit_locked:
    "This product already has stock movements in its selling unit.",
  retail_category_in_use:
    "Move or deactivate this category’s active products before making it inactive.",
  retail_inactive_category:
    "Select an active category or choose No category for an active product.",
};

export function retailError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : catalogError(code);
}
