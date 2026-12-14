"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { writeWorkspaceState } from "@/features/workspace/browser-state";
import { supplierAccess } from "./supplier-access";
import { writeSupplierDraft } from "./supplier-draft";
import {
  supplierDirectoryPath,
  supplierIdPattern,
  supplierSearchCookie,
  suppliersPath,
  type SupplierFields,
  type SupplierStatus,
} from "./suppliers";

export async function searchSuppliers(status: SupplierStatus, form: FormData) {
  const path = supplierDirectoryPath(status);
  const access = await supplierAccess();
  if (!access?.request.origin)
    redirect(`${path}${path.includes("?") ? "&" : "?"}error=search`);
  const input = form.get("q");
  const term =
    typeof input === "string" && !form.has("clear")
      ? Array.from(input.trim().replace(/[\p{Cc}\p{Cs}]/gu, ""))
          .slice(0, 80)
          .join("")
      : "";
  await writeWorkspaceState(
    supplierSearchCookie,
    access.session.csrfToken,
    access.request.origin,
    term || null,
    suppliersPath,
  );
  redirect(path);
}

export async function saveSupplier(
  id: string | null,
  revision: string | null,
  form: FormData,
) {
  if (id && !supplierIdPattern.test(id)) notFound();
  const path = `${suppliersPath}/${id ?? "new"}`;
  const requestId = form.get("requestId");
  const name = form.get("name");
  const phone = form.get("phone");
  const email = form.get("email");
  const address = form.get("address");
  if (
    (!id &&
      (typeof requestId !== "string" || !supplierIdPattern.test(requestId))) ||
    typeof name !== "string" ||
    name.length > 320 ||
    typeof phone !== "string" ||
    phone.length > 64 ||
    typeof email !== "string" ||
    email.length > 254 ||
    typeof address !== "string" ||
    address.length > 1100
  )
    redirect(`${path}?error=fields`);

  const fields: SupplierFields = { name, phone, email, address };
  const savedRequestId = typeof requestId === "string" ? requestId : undefined;
  const access = await supplierAccess();
  if (!access?.request.origin) redirect(`${path}?error=session`);
  if (!access.canManage) redirect(`${suppliersPath}?error=manage`);

  const response = await sessionApiRequest(
    id ? `suppliers/${id}` : "suppliers",
    access.request,
    {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(
        id ? { ...fields, revision } : { ...fields, requestId },
      ),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect(`${suppliersPath}?error=manage`);
  if (response?.status === 404) notFound();
  const result = await response?.json().catch(() => null);
  if (response?.status === 409) {
    if (id)
      redirect(
        `${suppliersPath}/${id}?error=${result?.code === "supplier_archived" ? "archived" : "stale"}`,
      );
    if (savedRequestId && result?.code === "supplier_request_used")
      redirect(`${suppliersPath}/${savedRequestId}?error=request`);
  }
  if (
    response?.ok &&
    typeof result?.id === "string" &&
    supplierIdPattern.test(result.id)
  ) {
    await writeSupplierDraft(
      access.session.csrfToken,
      access.request.origin,
      null,
    );
    revalidatePath(suppliersPath);
    redirect(
      `${suppliersPath}/${result.id}?saved=${id ? "updated" : "created"}`,
    );
  }

  await writeSupplierDraft(access.session.csrfToken, access.request.origin, {
    path,
    revision,
    fields,
    requestId: savedRequestId,
  });
  redirect(`${path}?error=${response?.status === 400 ? "fields" : "save"}`);
}

export async function changeSupplierStatus(
  id: string,
  revision: string,
  change: "archive" | "restore",
) {
  if (!supplierIdPattern.test(id)) notFound();
  const path = `${suppliersPath}/${id}`;
  const access = await supplierAccess();
  if (!access?.request.origin) redirect(`${path}?error=session`);
  if (!access.canManage) redirect(`${path}?error=manage`);

  const response = await sessionApiRequest(
    `suppliers/${id}/${change}`,
    access.request,
    {
      method: "POST",
      body: JSON.stringify({ revision }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect(`${path}?error=manage`);
  if (response?.status === 404) notFound();
  if (response?.status === 409) redirect(`${path}?error=stale`);
  if (!response?.ok) redirect(`${path}?error=status`);

  revalidatePath(suppliersPath);
  redirect(`${path}?saved=${change === "archive" ? "archived" : "restored"}`);
}
