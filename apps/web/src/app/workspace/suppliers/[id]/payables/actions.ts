"use server";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import { supplierIdPattern } from "@/features/suppliers/suppliers";

export async function savePayable(
  supplier: string,
  receipt: string | null,
  invoice: string | null,
  requestId: string,
  form: FormData,
) {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status !== "ready") redirect("/login");
  if (!session.capabilities.includes("finance:manage")) redirect("/workspace");
  if (
    !supplierIdPattern.test(supplier) ||
    Boolean(invoice) === Boolean(receipt) ||
    !supplierIdPattern.test(invoice ?? receipt ?? "")
  )
    redirect("/workspace/suppliers");
  const path = "/workspace/suppliers/" + supplier + "/payables";
  const method = form.get("method");
  const correction = form.get("correction");
  const body =
    invoice && correction
      ? {
          requestId,
          confirmed: form.has("confirmed"),
          paymentId: form.get("paymentId"),
          reason: form.get("reason"),
          kind: correction,
          ...(correction === "REPLACE"
            ? {
                amount: form.get("amount"),
                reference: form.get("reference"),
                method: form.get("newMethod"),
                appliedOn: form.get("appliedOn"),
              }
            : {}),
        }
      : {
          requestId,
          reference: form.get("reference"),
          amount: form.get("amount"),
          confirmed: form.has("confirmed"),
          ...(receipt
            ? {
                receiptId: receipt,
                issuedOn: form.get("issuedOn"),
                dueOn: form.get("dueOn"),
              }
            : {
                appliedOn: form.get("appliedOn"),
                ...(method === "RETURN"
                  ? {
                      kind: "CREDIT",
                      returnLineId: form.get("returnLineId"),
                      returnQuantity: form.get("returnQuantity"),
                      returnReason: form.get("returnReason"),
                    }
                  : method === "CREDIT"
                    ? { kind: "CREDIT" }
                    : { kind: "PAYMENT", method }),
              }),
        };
  const response = await sessionApiRequest(
    invoice
      ? `suppliers/${supplier}/payables/${invoice}/settlements`
      : `suppliers/${supplier}/payables`,
    request,
    {
      method: "POST",
      csrfToken: session.csrfToken,
      body: JSON.stringify(body),
    },
  );
  if (!response || response.status >= 500) redirect(path + "?result=unknown");
  if (response.ok) redirect(path + "?result=saved");
  if (response.status === 409) {
    const error = await response.json().catch(() => null);
    redirect(
      path +
        (error?.code === "corrected"
          ? "?result=corrected"
          : error?.code === "return_stock"
            ? "?result=stock"
            : error?.code === "balance"
              ? "?result=balance"
              : "?result=duplicate"),
    );
  }
  redirect(path + "?result=invalid");
}

export async function saveSplit(
  supplier: string,
  group: string | null,
  requestId: string,
  form: FormData,
) {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status !== "ready") redirect("/login");
  if (
    !session.capabilities.includes("finance:manage") ||
    !supplierIdPattern.test(supplier) ||
    (group !== null && !supplierIdPattern.test(group))
  )
    redirect("/workspace");
  const path = "/workspace/suppliers/" + supplier + "/payables";
  const base = { requestId, confirmed: form.has("confirmed") };
  const body = group
    ? { ...base, reason: form.get("reason") }
    : {
        ...base,
        reference: form.get("reference"),
        amount: form.get("amount"),
        method: form.get("splitMethod"),
        appliedOn: form.get("appliedOn"),
        allocations: Array.from(form.entries())
          .filter(([key, value]) => key.startsWith("allocate:") && value !== "")
          .map(([key, amount]) => ({ invoiceId: key.slice(9), amount })),
      };
  const response = await sessionApiRequest(
    `suppliers/${supplier}/payables/payments${group ? "/" + group + "/reverse" : ""}`,
    request,
    {
      method: "POST",
      csrfToken: session.csrfToken,
      body: JSON.stringify(body),
    },
  );
  if (!response || response.status >= 500) redirect(path + "?result=unknown");
  if (response.ok) redirect(path + "?result=saved");
  if (response.status === 409) {
    const data = await response.json().catch(() => null);
    redirect(
      path +
        "?result=" +
        (group
          ? "corrected"
          : data?.code === "balance"
            ? "balance"
            : "duplicate"),
    );
  }
  redirect(path + "?result=split");
}
