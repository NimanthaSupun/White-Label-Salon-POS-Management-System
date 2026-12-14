export const suppliersPath = "/workspace/suppliers";
export const supplierSearchCookie = "supplier_search";
export const supplierIdPattern =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type SupplierStatus = "active" | "archived";
export type SupplierSummary = {
  id: string;
  name: string;
  phone: string | null;
  archivedAt: string | null;
};
export type SupplierProfile = SupplierSummary & {
  email: string | null;
  address: string | null;
  revision: string;
};
export type SupplierPage = {
  items: SupplierSummary[];
  page: number;
  hasNext: boolean;
};
export type SupplierFields = {
  name: string;
  phone: string;
  email: string;
  address: string;
};

export function supplierDirectoryPath(status: SupplierStatus, page = 1) {
  const query = new URLSearchParams();
  if (status === "archived") query.set("status", "archived");
  if (page > 1) query.set("page", String(page));
  return query.size ? `${suppliersPath}?${query}` : suppliersPath;
}

const errors: Readonly<Record<string, string>> = {
  session: "Couldn’t verify your session. Please try again.",
  fields: "Check the supplier’s name, phone number, email, and address.",
  save: "Couldn’t confirm the save. Try the same details again.",
  stale:
    "This supplier changed. Review the current details before trying again.",
  archived: "Restore this supplier before editing.",
  status:
    "Couldn’t confirm the change. Review the current supplier status before retrying.",
  request: "This request already saved a supplier. Review its details below.",
  search: "Couldn’t apply the search. Please try again.",
  manage: "Only the salon owner can manage suppliers.",
};

export function supplierError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
