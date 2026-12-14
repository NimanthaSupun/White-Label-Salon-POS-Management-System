export const catalogPath = "/workspace/catalog";
export const catalogIdPattern =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type CatalogKind = "categories" | "services";
export type Category = {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
  revision: string;
};
export type CatalogService = {
  id: string;
  categoryId: string;
  categoryName: string;
  code: string;
  name: string;
  durationMinutes: number;
  priceMode: "FIXED" | "VARIABLE";
  basePrice: string;
  active: boolean;
  revision: string;
};
export type CatalogPage<T> = { items: T[]; page: number; hasNext: boolean };
export type ServiceOptions = {
  categories: Pick<Category, "id" | "name" | "active">[];
  currency: string;
};

export function catalogListPath(
  kind: CatalogKind,
  status = "active",
  search = "",
  page = 1,
) {
  const query = new URLSearchParams();
  if (kind === "categories") query.set("view", kind);
  if (status === "inactive") query.set("status", status);
  if (search) query.set("q", search);
  if (page > 1) query.set("page", String(page));
  return query.size ? `${catalogPath}?${query}` : catalogPath;
}

export function formatCatalogPrice(currency: string, price: string) {
  return `${currency} ${price.replace(/\B(?=(\d{3})+\.)/g, ",")}`;
}

export function readCatalogFilters(
  params: Record<string, string | string[] | undefined>,
) {
  const status = params.status === "inactive" ? "inactive" : "active";
  const page =
    typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page)
      ? Number(params.page)
      : 1;
  const search =
    typeof params.q === "string"
      ? Array.from(params.q.trim().replace(/[\p{Cc}\p{Cs}]/gu, ""))
          .slice(0, 80)
          .join("")
      : "";
  return {
    status,
    page,
    search,
    filters: new URLSearchParams({ status, page: String(page), q: search }),
  };
}

const errors: Readonly<Record<string, string>> = {
  session: "Couldn’t verify your session. Try again.",
  access: "Only the salon owner can edit the service catalog.",
  fields: "Check the entry’s required fields and try again.",
  missing: "That catalog entry or category is no longer available.",
  save: "The save could not be confirmed. Review the catalog before trying again.",
  catalog_stale: "This entry changed. Review the latest values before saving.",
  catalog_category_in_use:
    "Move or deactivate this category’s active services before making it inactive.",
  catalog_inactive_category: "Select an active category for an active service.",
  catalog_duplicate_name: "A category already uses this name.",
  catalog_duplicate_code: "A service already uses this code.",
};

export function catalogError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
