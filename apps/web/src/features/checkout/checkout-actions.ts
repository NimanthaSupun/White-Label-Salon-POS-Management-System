"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { inventorySearch } from "@/features/inventory/inventory";
import { writeWorkspaceState } from "@/features/workspace/browser-state";
import { checkoutAccess } from "./checkout-access";
import {
  cartPath,
  checkoutCustomerCookie,
  checkoutError,
  checkoutIdPattern,
  checkoutLineCookie,
  checkoutPath,
  type ItemKind,
  type LineDraft,
} from "./checkout";

function withNotice(path: string, key: string, value: string) {
  return `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams({ [key]: value })}`;
}

export async function startCheckout(id: string, appointment = false) {
  if (!checkoutIdPattern.test(id)) notFound();
  const fallback = appointment
    ? `/workspace/appointments/${id}?checkout=unavailable`
    : `${checkoutPath}?error=save&retry=${id}`;
  const access = await checkoutAccess();
  if (!access) redirect(fallback);
  const response = await sessionApiRequest(
    appointment ? `sales/from-appointment/${id}` : "sales",
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: appointment ? undefined : JSON.stringify({ requestId: id }),
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=checkout-access");
  const data = await response?.json().catch(() => null);
  if (
    response?.ok &&
    typeof data?.id === "string" &&
    checkoutIdPattern.test(data.id)
  ) {
    revalidatePath(checkoutPath);
    redirect(`${checkoutPath}/${data.id}`);
  }
  if (!appointment && data?.code === "checkout_request")
    redirect(`${checkoutPath}?error=checkout_request`);
  redirect(fallback);
}

export async function searchCheckoutCustomers(id: string, form: FormData) {
  if (!checkoutIdPattern.test(id)) notFound();
  const path = cartPath(id);
  const access = await checkoutAccess();
  if (!access?.request.origin) redirect(withNotice(path, "error", "search"));
  const term = form.has("clear") ? "" : inventorySearch(form.get("q"));
  await writeWorkspaceState(
    checkoutCustomerCookie,
    access.session.csrfToken,
    access.request.origin,
    term ? { id, term } : null,
    checkoutPath,
  );
  redirect(path);
}

async function change(
  id: string,
  endpoint: `sales/${string}`,
  method: "POST" | "PATCH",
  payload: Record<string, string>,
  path: string,
  line?: LineDraft,
) {
  if (!checkoutIdPattern.test(id)) notFound();
  const access = await checkoutAccess();
  if (!access?.request.origin) redirect(withNotice(path, "error", "save"));
  const response = await sessionApiRequest(endpoint, access.request, {
    method,
    csrfToken: access.session.csrfToken,
    body: JSON.stringify(payload),
  });
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=checkout-access");
  const data = await response?.json().catch(() => null);
  const error =
    response?.status === 400
      ? "fields"
      : checkoutError(data?.code)
        ? (data.code as string)
        : "save";
  await writeWorkspaceState(
    checkoutLineCookie,
    access.session.csrfToken,
    access.request.origin,
    !response?.ok && error !== "checkout_stale" && line ? line : null,
    checkoutPath,
  );
  if (!response?.ok) redirect(withNotice(path, "error", error));
  revalidatePath(checkoutPath);
  redirect(withNotice(path, "saved", "1"));
}

function fields(form: FormData, names: string[]) {
  const entries: Record<string, string> = {};
  for (const name of names) {
    const value = form.get(name);
    if (typeof value !== "string" || value.length > 80) return null;
    entries[name] = value;
  }
  return entries;
}

export async function chooseCustomer(
  id: string,
  revision: string,
  form: FormData,
) {
  const customer = fields(form, ["customerId"]);
  const path = cartPath(id);
  if (!customer) redirect(withNotice(path, "error", "fields"));
  await change(
    id,
    `sales/${id}/customer`,
    "PATCH",
    { ...customer, revision },
    path,
  );
}

export async function saveCheckoutLine(
  id: string,
  revision: string,
  kind: ItemKind,
  q: string,
  lineId: string | null,
  form: FormData,
) {
  if (lineId && !checkoutIdPattern.test(lineId)) notFound();
  const path = cartPath(id, kind, q);
  const values = fields(form, [
    "quantity",
    "staffId",
    "unitPrice",
    ...(!lineId ? ["itemId", "requestId"] : []),
  ]);
  if (!values) redirect(withNotice(path, "error", "fields"));
  await change(
    id,
    lineId ? `sales/${id}/lines/${lineId}` : `sales/${id}/lines`,
    lineId ? "PATCH" : "POST",
    lineId ? { ...values, revision } : { ...values, revision, kind },
    path,
    { id, revision, lineId: lineId ?? undefined, values },
  );
}

export async function removeCheckoutLine(
  id: string,
  revision: string,
  lineId: string,
) {
  if (!checkoutIdPattern.test(lineId)) notFound();
  await change(
    id,
    `sales/${id}/lines/${lineId}/remove`,
    "POST",
    { revision },
    cartPath(id),
  );
}
