"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { writeWorkspaceState } from "@/features/workspace/browser-state";
import { inventoryAccess } from "./inventory-access";
import {
  inventoryIdPattern,
  receiptDraftCookie,
  receiptError,
  receivingPath,
  stockPath,
  type ReceiptDraft,
} from "./inventory";

async function receivingAccess() {
  const access = await inventoryAccess();
  if (!access?.request.origin) return null;
  if (!access.canReceive) redirect(`${receivingPath}?error=access`);
  return { ...access, origin: access.request.origin };
}

async function save(
  id: string | null,
  revision: string | null,
  type: "header" | "line",
  q: string,
  fields: Record<string, string>,
  endpoint: "goods-receipts" | `goods-receipts/${string}`,
  method: "POST" | "PATCH",
) {
  const path = `${receivingPath}/${id ?? "new"}`;
  const query = new URLSearchParams(q ? { q } : {});
  const access = await receivingAccess();
  if (!access) redirect(`${path}?error=save`);

  const response = await sessionApiRequest(endpoint, access.request, {
    method,
    csrfToken: access.session.csrfToken,
    body: JSON.stringify(revision ? { ...fields, revision } : fields),
  });
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect(`${receivingPath}?error=access`);
  const result = await response?.json().catch(() => null);
  if (
    response?.ok &&
    typeof result?.id === "string" &&
    inventoryIdPattern.test(result.id)
  ) {
    await writeWorkspaceState(
      receiptDraftCookie,
      access.session.csrfToken,
      access.origin,
      null,
      receivingPath,
    );
    revalidatePath(receivingPath);
    query.set("saved", type === "line" ? "line" : id ? "updated" : "draft");
    redirect(`${receivingPath}/${result.id}?${query}`);
  }
  const code =
    response?.status === 400 && result?.code !== "receipt_expired"
      ? "fields"
      : receiptError(result?.code)
        ? (result.code as string)
        : "save";
  const draft = {
    path,
    revision,
    form: type,
    values: fields,
  } satisfies ReceiptDraft;
  await writeWorkspaceState(
    receiptDraftCookie,
    access.session.csrfToken,
    access.origin,
    code === "receipt_stale" || code === "receipt_posted" ? null : draft,
    receivingPath,
  );
  query.set("error", code);
  redirect(`${path}?${query}`);
}

function fields(form: FormData, names: string[]) {
  const values: Record<string, string> = {};
  for (const name of names) {
    const value = form.get(name);
    if (typeof value !== "string" || value.length > 200) return null;
    values[name] = value;
  }
  return values;
}

export async function saveReceiptHeader(
  id: string | null,
  revision: string | null,
  form: FormData,
) {
  if (id && !inventoryIdPattern.test(id)) notFound();
  const values = fields(form, [
    "supplierId",
    "receivedOn",
    "supplierReference",
    ...(!id ? ["requestId"] : []),
  ]);
  if (!values) redirect(`${receivingPath}/${id ?? "new"}?error=fields`);
  await save(
    id,
    revision,
    "header",
    "",
    values,
    id ? `goods-receipts/${id}` : "goods-receipts",
    id ? "PATCH" : "POST",
  );
}

export async function addReceiptLine(
  id: string,
  revision: string,
  q: string,
  form: FormData,
) {
  if (!inventoryIdPattern.test(id)) notFound();
  const values = fields(form, [
    "productId",
    "quantity",
    "unitCost",
    "lotNumber",
    "expiresOn",
    "requestId",
  ]);
  if (!values) redirect(`${receivingPath}/${id}?error=fields`);
  await save(
    id,
    revision,
    "line",
    q,
    values,
    `goods-receipts/${id}/lines`,
    "POST",
  );
}

export async function changeReceipt(
  id: string,
  revision: string,
  lineId?: string,
) {
  if (
    !inventoryIdPattern.test(id) ||
    (lineId && !inventoryIdPattern.test(lineId))
  )
    notFound();
  const path = `${receivingPath}/${id}`;
  const access = await receivingAccess();
  if (!access) redirect(`${path}?error=save`);
  const response = await sessionApiRequest(
    lineId
      ? `goods-receipts/${id}/lines/${lineId}/remove`
      : `goods-receipts/${id}/post`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({ revision }),
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect(`${receivingPath}?error=access`);
  if (response?.ok) {
    revalidatePath(receivingPath);
    revalidatePath(stockPath);
    redirect(`${path}?saved=${lineId ? "removed" : "posted"}`);
  }
  const error = await response?.json().catch(() => null);
  const code = receiptError(error?.code) ? (error.code as string) : "save";
  redirect(`${path}?error=${code}`);
}
