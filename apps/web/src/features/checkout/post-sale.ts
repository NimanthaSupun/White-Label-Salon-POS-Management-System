"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { lowStockPath, stockPath } from "@/features/inventory/inventory";
import { writeWorkspaceState } from "@/features/workspace/browser-state";
import { checkoutAccess } from "./checkout-access";
import {
  checkoutError,
  checkoutIdPattern,
  checkoutPath,
  paymentAmountPattern,
  paymentCookie,
  tenders,
} from "./checkout";

const amountPattern = new RegExp(`^${paymentAmountPattern}$`);

function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function postSale(
  id: string,
  revision: string,
  taxPolicyId: string | null,
  requestId: string,
  form: FormData,
) {
  if (!checkoutIdPattern.test(id) || !checkoutIdPattern.test(requestId))
    notFound();
  const receipt = `${checkoutPath}/${id}`;
  const path = `${receipt}/payment`;
  const access = await checkoutAccess();
  if (!access?.request.origin) redirect(`${path}?error=payment_save`);
  if (!access.session.capabilities.includes("checkout:post"))
    redirect("/workspace?notice=checkout-access");

  const values: Record<string, string> = {};
  const payments = [];
  let fieldsValid = true;
  for (const tender of tenders) {
    const amount = field(form, tender.amount);
    const detail = field(form, tender.detail);
    const cash = tender.method === "CASH";
    if (amountPattern.test(amount)) values[tender.amount] = amount;
    if (cash && amountPattern.test(detail)) values[tender.detail] = detail;
    if (!amount) {
      if (detail) fieldsValid = false;
      continue;
    }
    if (
      !amountPattern.test(amount) ||
      (cash && detail && !amountPattern.test(detail)) ||
      (!cash && !/^[A-Za-z0-9][A-Za-z0-9._/-]{4,39}$/.test(detail))
    ) {
      fieldsValid = false;
      continue;
    }
    payments.push(
      cash
        ? { method: tender.method, amount, cashTendered: detail || undefined }
        : { method: tender.method, amount, reference: detail },
    );
  }

  const response = fieldsValid
    ? await sessionApiRequest(`sales/${id}/post`, access.request, {
        method: "POST",
        csrfToken: access.session.csrfToken,
        body: JSON.stringify({ requestId, revision, payments, taxPolicyId }),
      })
    : null;
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=checkout-access");
  if (response?.status === 404) notFound();
  const data = await response?.json().catch(() => null);
  const posted = response?.ok;
  const error =
    !fieldsValid || response?.status === 400
      ? "payment_fields"
      : checkoutError(data?.code)
        ? String(data.code)
        : "payment_save";
  await writeWorkspaceState(
    paymentCookie,
    access.session.csrfToken,
    access.request.origin,
    posted || error === "checkout_stale" || error === "checkout_posted"
      ? null
      : { revision, requestId, values },
    path,
  );
  if (error === "checkout_posted") redirect(`${receipt}?error=checkout_posted`);
  if (!posted) redirect(`${path}?error=${error}`);
  revalidatePath(checkoutPath);
  revalidatePath(stockPath);
  revalidatePath(lowStockPath);
  redirect(receipt);
}
