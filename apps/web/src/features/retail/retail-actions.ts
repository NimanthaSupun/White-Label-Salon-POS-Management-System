"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { catalogAccess } from "@/features/catalog/catalog-access";
import { catalogIdPattern } from "@/features/catalog/catalog";
import { writeWorkspaceState } from "@/features/workspace/browser-state";
import {
  retailDraftCookie,
  retailEndpoints,
  retailError,
  retailPath,
  type RetailDraft,
  type RetailKind,
} from "./retail";

export async function saveRetailEntry(
  kind: RetailKind,
  id: string | null,
  revision: string | null,
  form: FormData,
) {
  if (
    (kind !== "products" && kind !== "categories") ||
    (id && !catalogIdPattern.test(id))
  )
    redirect(retailPath);
  const path = `${retailPath}/${kind}/${id ?? "new"}`;
  const access = await catalogAccess();
  if (!access?.request.origin) redirect(`${path}?error=session`);
  if (!access.canManage) redirect(`${retailPath}?error=access`);

  const names =
    kind === "products"
      ? [
          "name",
          "status",
          "sku",
          "barcode",
          "categoryId",
          "unit",
          "sellingPrice",
          "reorderLevel",
        ]
      : ["name", "status"];
  const values: Record<string, string> = {};
  for (const name of names) {
    const value = form.get(name);
    if (typeof value !== "string" || value.length > 320)
      redirect(`${path}?error=fields`);
    values[name] = value;
  }
  const { status, ...fields } = values;
  if (status !== "active" && status !== "inactive")
    redirect(`${path}?error=fields`);
  const payload = { ...fields, active: status === "active" };
  const endpoint = retailEndpoints[kind];
  const response = await sessionApiRequest(
    id ? `${endpoint}/${id}` : endpoint,
    access.request,
    {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(id ? { ...payload, revision } : payload),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect(`${retailPath}?error=access`);

  const result = await response?.json().catch(() => null);
  if (
    response?.ok &&
    typeof result?.id === "string" &&
    catalogIdPattern.test(result.id)
  ) {
    await writeWorkspaceState(
      retailDraftCookie,
      access.session.csrfToken,
      access.request.origin,
      null,
      retailPath,
    );
    revalidatePath(retailPath);
    redirect(
      `${retailPath}/${kind}/${result.id}?saved=${id ? "updated" : "created"}`,
    );
  }
  const error =
    response?.status === 400
      ? "fields"
      : response?.status === 404
        ? "missing"
        : response?.status === 409 && retailError(result?.code)
          ? (result.code as string)
          : "save";
  const draft = { entry: path, values } satisfies RetailDraft;
  await writeWorkspaceState(
    retailDraftCookie,
    access.session.csrfToken,
    access.request.origin,
    error === "catalog_stale" ? null : draft,
    retailPath,
  );
  redirect(`${path}?error=${encodeURIComponent(error)}`);
}
