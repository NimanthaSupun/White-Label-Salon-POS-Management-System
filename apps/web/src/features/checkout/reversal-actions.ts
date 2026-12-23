"use server";
import { redirect, notFound } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { checkoutAccess } from "./checkout-access";
import { checkoutIdPattern, checkoutPath } from "./checkout";

async function save(
  id: string,
  operation: "abandon" | "reversals" | "window",
  input: unknown,
) {
  if (!checkoutIdPattern.test(id)) notFound();
  const access = await checkoutAccess();
  if (!access?.session.capabilities.includes("checkout:reverse"))
    redirect("/workspace");
  return sessionApiRequest(
    operation === "window" ? "sales/refund-window" : `sales/${id}/${operation}`,
    access.request,
    {
      method: operation === "window" ? "PATCH" : "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify(input),
    },
  );
}
export async function abandonDraft(
  id: string,
  revision: string,
  requestId: string,
  form: FormData,
) {
  const result =
    form.has("confirm") &&
    (await save(id, "abandon", {
      requestId,
      revision,
      reason: form.get("reason"),
    }));
  redirect(
    result && result.ok ? checkoutPath : `${checkoutPath}/${id}?abandon=failed`,
  );
}
export async function changeWindow(id: string, form: FormData) {
  const days = form.get("days");
  const result =
    typeof days === "string" &&
    /^\d{1,3}$/.test(days) &&
    (await save(id, "window", { days: Number(days) }));
  redirect(
    `${checkoutPath}/${id}/reversals?${result && result.ok ? "saved=1" : "error=window"}`,
  );
}
export async function confirmCorrection(
  id: string,
  selection: {
    kind: string;
    lines: unknown[];
    revision: string;
    requestId: string;
  },
  paymentIds: string[],
  form: FormData,
) {
  const payments = paymentIds.flatMap((paymentId) => {
    const amount = form.get(paymentId);
    const reference = form
      .get("ref" + paymentId)
      ?.toString()
      .trim();
    return amount || reference
      ? [{ paymentId, amount, reference: reference || undefined }]
      : [];
  });
  const response = await save(id, "reversals", {
    ...selection,
    payments,
    reason: form.get("reason"),
    confirmed: form.has("confirm"),
  });
  const path = `${checkoutPath}/${id}/reversals`;
  if (response?.ok) {
    const receipt = (await response.json()) as { id: string };
    redirect(`${path}/${receipt.id}`);
  }
  redirect(
    `${path}?error=${response?.status === 409 ? "balance" : response?.status === 400 ? "fields" : "save"}`,
  );
}
