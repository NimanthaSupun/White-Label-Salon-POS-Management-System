export const customersPath = "/workspace/customers";

export const customerIdPattern =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type CustomerSummary = {
  id: string;
  displayName: string;
  phone: string | null;
  archivedAt: string | null;
};

export type CustomerProfile = CustomerSummary & {
  email: string | null;
  revision: string;
};

export type CustomerDraft = {
  displayName: string;
  phone: string;
  email: string;
};
export type CustomerPage = {
  items: CustomerSummary[];
  page: number;
  hasNext: boolean;
};
export type CustomerStatus = "active" | "archived";
