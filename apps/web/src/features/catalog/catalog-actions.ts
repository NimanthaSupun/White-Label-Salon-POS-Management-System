"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { catalogAccess } from "./catalog-access";
import {
  catalogError,
  catalogIdPattern,
  catalogPath,
  type CatalogKind,
} from "./catalog";

function wholeNumber(form: FormData, field: string) {
  const value = form.get(field);
  return typeof value === "string" && /^\d{1,10}$/.test(value)
    ? Number(value)
    : null;
}

export async function saveCatalogEntry(
  kind: CatalogKind,
  id: string | null,
  revision: string | null,
  form: FormData,
) {
  if (kind !== "categories" && kind !== "services") redirect(catalogPath);
  if (id && !catalogIdPattern.test(id)) redirect(catalogPath);
  const path = `${catalogPath}/${kind}/${id ?? "new"}`;
  const access = await catalogAccess();
  if (!access) redirect(`${path}?error=session`);
  if (!access.canManage) redirect(`${catalogPath}?error=access`);

  const name = form.get("name");
  const status = form.get("status");
  const base = { name, active: status === "active" };
  const fields =
    kind === "categories"
      ? {
          ...base,
          sortOrder: wholeNumber(form, "sortOrder"),
        }
      : {
          ...base,
          categoryId: form.get("categoryId"),
          code: form.get("code"),
          durationMinutes: wholeNumber(form, "durationMinutes"),
          priceMode: form.get("priceMode"),
          basePrice: form.get("basePrice"),
        };
  if (
    (status !== "active" && status !== "inactive") ||
    Object.values(fields).some(
      (value) =>
        value === null ||
        (typeof value === "string" && value.length > 320) ||
        value instanceof File,
    )
  )
    redirect(`${path}?error=fields`);

  const response = await sessionApiRequest(
    id ? `catalog/${kind}/${id}` : `catalog/${kind}`,
    access.request,
    {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(id ? { ...fields, revision } : fields),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect(`${catalogPath}?error=access`);
  if (response?.status === 404) redirect(`${path}?error=missing`);
  if (response?.status === 409) {
    const result = await response.json().catch(() => null);
    const code =
      typeof result?.code === "string" && catalogError(result.code)
        ? result.code
        : "save";
    redirect(`${path}?error=${code}`);
  }
  if (response?.status === 400) redirect(`${path}?error=fields`);
  if (!response?.ok) redirect(`${path}?error=save`);
  const saved = await response.json().catch(() => null);
  const savedId =
    typeof saved?.id === "string" && catalogIdPattern.test(saved.id)
      ? saved.id
      : id;
  revalidatePath(catalogPath);
  redirect(
    savedId
      ? `${catalogPath}/${kind}/${savedId}?saved=${id ? "updated" : "created"}`
      : catalogPath,
  );
}
