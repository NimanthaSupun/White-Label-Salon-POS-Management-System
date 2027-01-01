"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { customerAccess } from "./customer-access";
import { writeCustomerState } from "./customer-browser-state";
import {
  customerIdPattern,
  customersPath,
  type CustomerDraft,
  type CustomerStatus,
} from "./customers";

export async function searchCustomers(status: CustomerStatus, form: FormData) {
  const access = await customerAccess();
  const listPath =
    status === "archived" ? `${customersPath}?status=archived` : customersPath;
  if (!access?.request.origin)
    redirect(`${listPath}${listPath.includes("?") ? "&" : "?"}searchError=1`);

  const query = form.get("q");
  const search =
    typeof query === "string" && !form.has("clear")
      ? Array.from(query.trim().replace(/[\p{Cc}\p{Cs}]/gu, ""))
          .slice(0, 80)
          .join("")
      : "";
  await writeCustomerState(
    "customer_search",
    access.session.csrfToken,
    access.request.origin,
    search || null,
  );
  redirect(listPath);
}

export async function saveCustomer(
  id: string | null,
  revision: string | null,
  form: FormData,
) {
  if (id && !customerIdPattern.test(id)) redirect(customersPath);
  const path = id ? `${customersPath}/${id}` : `${customersPath}/new`;
  const access = await customerAccess();
  if (!access?.request.origin) redirect(`${path}?error=session`);

  const displayName = form.get("displayName");
  const phone = form.get("phone");
  const email = form.get("email");
  if (
    typeof displayName !== "string" ||
    displayName.length > 320 ||
    typeof phone !== "string" ||
    phone.length > 64 ||
    typeof email !== "string" ||
    email.length > 254
  )
    redirect(`${path}?error=fields`);

  const fields: CustomerDraft = { displayName, phone, email };
  const response = await sessionApiRequest(
    id ? `customers/${id}` : "customers",
    access.request,
    {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(id ? { ...fields, revision } : fields),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=customers-access");
  if (response?.status === 404) redirect(`${path}?error=missing`);

  if (response?.status === 400) {
    await writeCustomerState(
      "customer_draft",
      access.session.csrfToken,
      access.request.origin,
      { path, fields },
    );
    redirect(`${path}?error=fields`);
  }
  if (response?.status === 409) redirect(`${path}?error=stale`);
  if (!response?.ok) redirect(`${path}?error=save`);
  const saved = await response.json().catch(() => null);
  const savedId =
    typeof saved?.id === "string" && customerIdPattern.test(saved.id)
      ? saved.id
      : id;
  if (!savedId) redirect(customersPath);

  await writeCustomerState(
    "customer_draft",
    access.session.csrfToken,
    access.request.origin,
    null,
  );
  revalidatePath(customersPath);
  redirect(`${customersPath}/${savedId}?saved=${id ? "updated" : "created"}`);
}

export async function archiveCustomer(id: string, revision: string) {
  if (!customerIdPattern.test(id)) redirect(customersPath);
  const path = `${customersPath}/${id}`;
  const access = await customerAccess();
  if (!access) redirect(`${path}?error=session`);
  if (!access.session.capabilities.includes("customers:archive"))
    redirect(`${path}?error=archive-access`);

  const response = await sessionApiRequest(
    `customers/${id}/archive`,
    access.request,
    {
      method: "POST",
      body: JSON.stringify({ revision }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect(`${path}?error=archive-access`);
  if (response?.status === 404) redirect(`${path}?error=missing`);
  if (response?.status === 409) redirect(`${path}?error=stale`);
  if (!response?.ok) redirect(`${path}?error=archive`);

  revalidatePath(customersPath);
  redirect(`${customersPath}?status=archived&archived=1`);
}

export async function saveCare(
  id: string,
  revision: string,
  page: number,
  kind: "profile" | "treatment" | "withdraw",
  lineId: string | null,
  form: FormData,
) {
  if (!customerIdPattern.test(id)) redirect(customersPath);
  const access = await customerAccess();
  const path = `${customersPath}/${id}`;
  if (
    !access?.request.origin ||
    !access.session.capabilities.includes("customers:care")
  )
    redirect(path);
  const fields =
    kind === "withdraw"
      ? { confirmed: form.has("confirmed") }
      : kind === "profile"
        ? {
            consent: form.has("consent"),
            birthDate: form.get("birthDate"),
            allergies: form.get("allergies"),
            skinNotes: form.get("skinNotes"),
          }
        : {
            consent: form.has("consent"),
            lineId,
            formula: form.get("formula"),
            colourCode: form.get("colourCode"),
            notes: form.get("notes"),
          };
  const response = await sessionApiRequest(
    `customers/${id}/care`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({ revision, kind, ...fields }),
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  const result = response?.ok
    ? kind
    : response?.status === 409
      ? "stale"
      : response?.status === 400
        ? "invalid"
        : "failed";
  revalidatePath(path);
  redirect(`${path}?care=${page}&result=${result}`);
}
