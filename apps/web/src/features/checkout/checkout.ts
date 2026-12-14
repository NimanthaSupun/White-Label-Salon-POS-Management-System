export const checkoutPath = "/workspace/checkout";
export const checkoutIdPattern =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const checkoutCustomerCookie = "checkout_customer_search";
export const checkoutLineCookie = "checkout_line_draft";

export type ItemKind = "service" | "product";
export type CheckoutSummary = {
  id: string;
  appointmentId: string | null;
  customerId: string | null;
  customerName: string | null;
  revision: string;
  currency: string;
};
export type CheckoutLine = {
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
  subtotal: string;
  unpriced: number;
  lines: CheckoutLine[];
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
};

export function checkoutError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
