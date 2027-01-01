export const checkoutPath = "/workspace/checkout";
export const checkoutIdPattern =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const checkoutCustomerCookie = "checkout_customer_search";
export const checkoutLineCookie = "checkout_line_draft";
export const paymentCookie = "checkout_payment";

export const tenders = [
  { method: "CASH", label: "Cash", amount: "cash", detail: "cashTendered" },
  { method: "CARD", label: "Card", amount: "card", detail: "cardReference" },
  {
    method: "BANK_TRANSFER",
    label: "Bank transfer",
    amount: "bank",
    detail: "bankReference",
  },
] as const;
export const paymentAmountPattern = "[0-9]{1,12}([.][0-9]{1,2})?";
type PaymentMethod =
  "VOUCHER" | "POINTS" | "ADVANCE" | (typeof tenders)[number]["method"];
export type PaymentAttempt = {
  revision: string;
  requestId: string;
  values: Record<string, string>;
};

export type ItemKind = "service" | "product";
export type CheckoutSummary = {
  id: string;
  appointmentId: string | null;
  customerId: string | null;
  customerName: string | null;
  revision: string;
  currency: string;
  status: "DRAFT" | "POSTED";
  total: string | null;
  receiptNumber: string | null;
  postedAt: string | null;
};

export type ReceiptAmounts = Pick<
  CheckoutDraft,
  | "currency"
  | "subtotal"
  | "hasDiscount"
  | "itemDiscountTotal"
  | "billDiscountAmount"
  | "totalDiscount"
>;
type TaxSummary = {
  mode: string;
  rate: string;
  amount: string;
  excluding: string | null;
};
export type PrintableReceipt = ReceiptAmounts & {
  earnedPoints?: string;
  tax?: TaxSummary;
  salon: {
    businessName: string;
    logoUrl: string | null;
    address: string | null;
    phone: string | null;
    brNumber: string | null;
  } | null;
  receiptNumber: string;
  postedAt: string;
  total: string;
  lines: Pick<
    CheckoutLine,
    | "id"
    | "name"
    | "unit"
    | "quantity"
    | "unitPrice"
    | "lineTotal"
    | "itemDiscountAmount"
    | "allocatedBillDiscount"
    | "netAmount"
    | "taxAmount"
    | "taxClass"
  >[];
  payments: Omit<CheckoutDraft["payments"][number], "reference">[];
};
export type Discount = {
  kind: "PERCENTAGE" | "FIXED_AMOUNT";
  value: string;
  reason?: string;
};
export type CheckoutLine = {
  taxAmount?: string;
  taxClass?: string | null;
  itemDiscount: Discount | null;
  itemDiscountAmount: string;
  allocatedBillDiscount: string;
  netAmount: string | null;
  id: string;
  kind: ItemKind;
  name: string;
  unit: string;
  staffId: string | null;
  staffName: string | null;
  fromAppointment: boolean;
  quantity: string;
  variablePrice: boolean;
  unitPrice: string | null;
  lineTotal: string | null;
};
export type CheckoutDraft = CheckoutSummary & {
  earnedPoints?: string;
  taxPolicyId: string | null;
  taxIssue: string | null;
  tax: TaxSummary;
  discountEntryEnabled: boolean;
  hasDiscount: boolean;
  billDiscount: Discount | null;
  billDiscountAmount: string;
  itemDiscountTotal: string;
  totalDiscount: string;
  payable: string | null;
  subtotal: string;
  unpriced: number;
  lines: CheckoutLine[];
  payments: {
    method: PaymentMethod;
    amount: string;
    cashTendered: string | null;
    change: string | null;
    reference: string | null;
  }[];
};
export type CheckoutStaff = {
  id: string;
  displayName: string;
  employeeCode: string;
};
export type CartItem = {
  id: string;
  name: string;
  code: string;
  price: string;
  variable: boolean;
};
export type LineDraft = {
  id: string;
  revision: string;
  lineId?: string;
  values: Record<string, string>;
};

export function cartPath(id: string, kind: ItemKind = "service", q = "") {
  const query = new URLSearchParams();
  if (kind === "product") query.set("kind", "product");
  if (q) query.set("q", q);
  return query.size
    ? `${checkoutPath}/${id}?${query}`
    : `${checkoutPath}/${id}`;
}

const errors: Readonly<Record<string, string>> = {
  tax_disabled:
    "Tax calculation is disabled in this environment. Contact the owner.",
  tax_classification:
    "Ask the owner to classify every item in Tax policies before payment.",
  discount_reason:
    "Enter a reason of 3–250 characters without control characters.",
  discount_value:
    "Use a positive discount with up to two decimal places that saves at least one cent.",
  discount_base:
    "The discount exceeds the eligible amount. Reduce it or remove it before changing the cart.",
  discount_cap: "Reduce the discount to stay within the permitted limit.",
  discount_payable: "Leave at least LKR 0.01 payable after discounts.",
  checkout_posted:
    "This sale was already posted. Compare the receipt with the payment you received before collecting anything else.",
  access: "Your role does not have access to checkout.",
  fields: "Check the selected item, quantity, staff member, and price.",
  save: "Couldn’t confirm the change. Review the draft and try again.",
  search: "Couldn’t search for a customer.",
  checkout_stale:
    "The draft changed. Review the latest contents before saving.",
  checkout_customer: "Choose an active customer.",
  checkout_customer_linked:
    "This draft uses the customer from the appointment.",
  checkout_item: "Choose an active catalog item.",
  checkout_staff: "Choose an active staff member.",
  checkout_fixed_price:
    "Fixed-price items use their saved price. Leave the variable price field empty.",
  checkout_service_line:
    "Choose a staff member and enter a whole quantity for services.",
  checkout_linked:
    "Appointment services keep the completed quantity and stylist.",
  checkout_line_limit: "A draft can contain up to 50 lines.",
  checkout_total: "This draft exceeds the maximum subtotal.",
  checkout_request:
    "This request was already used. Review the draft before trying again.",
  checkout_incomplete:
    "Add items and finish pricing the cart before taking payment.",
  checkout_materials:
    "Check the service recipe and unexpired back-bar stock with the owner. Re-enter any actual usage before retrying.",
  checkout_stock:
    "There isn’t enough unexpired retail stock to post this sale. Review the cart and stock levels.",
  checkout_retail_changed:
    "A retail item changed. Review the cart before taking payment.",
  payment_fields:
    "Check the amounts and payment references. Use up to two decimal places.",
  payment_save:
    "Couldn’t confirm the sale. Check this checkout before collecting any further payment.",
  payment_cash: "Cash received must cover the cash portion of the sale.",
  package_changed:
    "Session availability changed. Review the customer’s package and try again.",
  points_balance: "Review the customer's available points and amount due.",
  voucher_invalid: "Check the gift code, validity and available amount.",
  advance_balance:
    "Customer credit changed. Review the available balance and payment amounts.",
  payment_balance: "The payment amounts must add up to the sale total.",
};

export function checkoutError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
