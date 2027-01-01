"use server";
import { redirect, notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sessionApiRequest } from "@/features/auth/session";
import { inventoryAccess } from "./inventory-access";
import { inventoryIdPattern, stockPath } from "./inventory";

export async function postStock(
  productId: string,
  revision: string,
  requestId: string,
  operation:
    | "internal-adjustments"
    | "internal-counts"
    | "transfers"
    | "counts"
    | "adjustments"
    | "opening-valuations",
  form: FormData,
) {
  if (
    !inventoryIdPattern.test(productId) ||
    !inventoryIdPattern.test(requestId) ||
    ![
      "internal-adjustments",
      "internal-counts",
      "transfers",
      "counts",
      "adjustments",
      "opening-valuations",
    ].includes(operation)
  )
    notFound();
  const access = await inventoryAccess();
  if (!access?.session.capabilities.includes("inventory:valuation"))
    redirect(stockPath);
  const path = `${stockPath}/valuation?productId=${productId}`;
  const unitCost = form.get("unitCost") || undefined;
  const fields =
    operation === "transfers"
      ? {
          direction: form.get("direction"),
          quantity: form.get("quantity"),
          internalUnit: form.get("internalUnit"),
          factor: form.get("factor"),
          confirmed: form.has("confirmed"),
        }
      : operation === "counts" || operation === "internal-counts"
        ? { countedQuantity: form.get("quantity"), unitCost }
        : operation === "adjustments" || operation === "internal-adjustments"
          ? { kind: form.get("kind"), quantity: form.get("quantity"), unitCost }
          : {
              totalValue: form.get("totalValue"),
              evidence: form.get("evidence"),
            };
  const response = await sessionApiRequest(
    `stock/${operation}`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        productId,
        revision,
        requestId,
        reason: form.get("reason"),
        ...fields,
      }),
    },
  );
  if (response?.ok) {
    revalidatePath(stockPath, "layout");
    redirect(path + "&saved=1");
  }
  redirect(
    path +
      (operation === "transfers" ? "&transfer=1" : "") +
      "&error=" +
      (response?.status === 409
        ? "changed"
        : response?.status === 400
          ? "fields"
          : "save"),
  );
}
