"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { staffAccess } from "./staff-access";
import { staffHoursError } from "./staff-schedule";
import { staffIdPattern, staffPath } from "./staff";

export async function saveStaffHours(
  staffId: string,
  change:
    | { type: "create" }
    | { type: "end" | "cancel"; id: string; revision: string },
  form: FormData,
) {
  if (!staffIdPattern.test(staffId)) redirect(staffPath);
  const page = `${staffPath}/${staffId}`;
  function showError(code: string): never {
    redirect(`${page}?hoursError=${code}#working-hours`);
  }
  const access = await staffAccess();
  if (!access) showError("session");

  const effectiveTo = form.get("effectiveTo");
  const base = `staff/${staffId}/schedule` as const;
  let path: `staff/${string}` = base;
  let body: Record<string, unknown>;
  if (change.type === "create") {
    const day = form.get("weekday");
    const startsAt = form.get("startsAt");
    const endsAt = form.get("endsAt");
    const effectiveFrom = form.get("effectiveFrom");
    if (
      typeof day !== "string" ||
      !/^[1-7]$/.test(day) ||
      typeof startsAt !== "string" ||
      typeof endsAt !== "string" ||
      typeof effectiveFrom !== "string" ||
      typeof effectiveTo !== "string"
    )
      showError("fields");
    body = {
      weekday: Number(day),
      startsAt,
      endsAt,
      effectiveFrom,
      effectiveTo: effectiveTo || null,
    };
  } else {
    if (!staffIdPattern.test(change.id)) showError("missing");
    path = `${base}/${change.id}/${change.type}`;
    if (change.type === "end" && typeof effectiveTo !== "string")
      showError("fields");
    body =
      change.type === "end"
        ? { effectiveTo, revision: change.revision }
        : { revision: change.revision };
  }

  const response = await sessionApiRequest(path, access.request, {
    method: "POST",
    body: JSON.stringify(body),
    csrfToken: access.session.csrfToken,
  });
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=staff-access");
  if (response?.status === 404) showError("missing");
  if (response?.status === 400 || response?.status === 409) {
    const result = await response.json().catch(() => null);
    showError(
      typeof result?.code === "string" && staffHoursError(result.code)
        ? result.code
        : "fields",
    );
  }
  if (!response?.ok) showError("unavailable");

  revalidatePath(page);
  redirect(`${page}?hours=${change.type}#working-hours`);
}
