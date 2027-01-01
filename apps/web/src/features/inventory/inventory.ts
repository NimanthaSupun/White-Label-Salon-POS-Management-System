export const receivingPath = "/workspace/receiving";
export const stockPath = "/workspace/stock";
export const lowStockPath = `${stockPath}/low-stock` as const;
export const receiptDraftCookie = "goods_receipt_draft";
export const inventoryIdPattern =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type ReceiptStatus = "DRAFT" | "POSTED";
export type ReceiptSummary = {
  id: string;
  status: ReceiptStatus;
  supplierId: string;
  supplierReference: string | null;
  supplierName: string;
  receivedOn: string;
  receiptNumber: string | null;
  totalCost: string | null;
  postedAt: string | null;
};
export type ReceiptLine = {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  quantity: string;
  lotNumber: string | null;
  expiresOn: string | null;
  unitCost: string;
  sellingPrice: string;
  lineTotal: string;
};
export type Receipt = ReceiptSummary & {
  draftTotal: string | null;
  revision: string;
  currency: string;
  lines: ReceiptLine[];
};
export type ReceiptOptions = {
  suppliers: { id: string; name: string; phone: string | null }[];
  today: string;
};
export type ReceiptDraft = {
  path: string;
  revision: string | null;
  form: "header" | "line";
  values: Record<string, string>;
};
export type MovementPage = {
  page: number;
  hasNext: boolean;
  onHand: string | null;
  product: { id: string; name: string; sku: string; unit: string } | null;
  items: {
    id: string;
    kind: string;
    productId: string;
    productName: string;
    sku: string;
    unit: string;
    location: string;
    quantity: string;
    lots: {
      quantity: string;
      lotNumber: string | null;
      expiresOn: string | null;
    }[];
    occurredAt: string;
    receiptId: string | null;
    receiptNumber: string | null;
    saleId: string | null;
    saleReceiptNumber: string | null;
  }[];
};

export type LowStockPage = {
  page: number;
  hasNext: boolean;
  items: {
    id: string;
    name: string;
    sku: string;
    unit: string;
    onHand: string;
    reorderLevel: string;
    status: "OUT_OF_STOCK" | "LOW_STOCK";
  }[];
};

export function inventoryPage(value: unknown) {
  return typeof value === "string" && /^[1-9]\d{0,5}$/.test(value)
    ? Number(value)
    : 1;
}

export function inventorySearch(value: unknown) {
  return typeof value === "string"
    ? Array.from(value.trim().replace(/[\p{Cc}\p{Cs}]/gu, ""))
        .slice(0, 80)
        .join("")
    : "";
}

export function stockUrl({
  productId,
  page,
  q,
}: {
  productId?: string;
  page?: number;
  q?: string;
}) {
  const query = new URLSearchParams();
  if (productId) query.set("productId", productId);
  if (page && page > 1) query.set("page", String(page));
  if (q) query.set("q", q);
  return query.size ? `${stockPath}?${query}` : stockPath;
}

export function lowStockUrl(q: string, page = 1) {
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (page > 1) query.set("page", String(page));
  return query.size ? `${lowStockPath}?${query}` : lowStockPath;
}

const errors: Readonly<Record<string, string>> = {
  access: "Your role cannot manage goods receipts.",
  fields: "Check the date, product, quantity, and unit cost.",
  save: "Couldn’t confirm the change. Review the receipt before trying again.",
  receipt_expired: "Check expiry dates. Remove expired items before posting.",
  receipt_stale:
    "This receipt changed. Review the latest draft before trying again.",
  receipt_posted: "This receipt has already posted.",
  receipt_empty: "Add at least one product before posting.",
  receipt_supplier: "Select an active supplier before continuing.",
  receipt_product:
    "Choose an active product. Remove any inactive products before posting.",
  receipt_product_unit:
    "A product’s selling unit changed. Remove the line and enter the quantity in its new unit.",
  receipt_total: "The receipt exceeds the maximum supported total.",
  receipt_line_limit: "A goods receipt can contain up to 50 lines.",
  receipt_request_used:
    "This request already saved a receipt or line. Review the current draft.",
};

export function receiptError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
