"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { staffAccess } from "./staff-access";
import { staffIdPattern, staffPath } from "./staff";
import { staffAssignmentError } from "./staff-assignments";

export async function saveStaffAssignment(
  staffId: string,
  existingServiceId: string | null,
  revision: string | null,
  active: boolean,
  form: FormData,
) {
  if (!staffIdPattern.test(staffId)) redirect(staffPath);
  const profilePath = `${staffPath}/${staffId}`;
  function showError(code: string): never {
    redirect(`${profilePath}?assignmentError=${code}#assigned-services`);
  }
  const access = await staffAccess();
  if (!access) showError("session");
  const serviceId = existingServiceId ?? form.get("serviceId");
  if (typeof serviceId !== "string" || !staffIdPattern.test(serviceId))
    showError("fields");

  const response = await sessionApiRequest(
    `staff/${staffId}/services/${serviceId}`,
    access.request,
    {
      method: "PATCH",
      body: JSON.stringify({ active, revision }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=staff-access");
  if (response?.status === 404) showError("missing");
  if (response?.status === 400) showError("fields");
  if (response?.status === 409) {
    const result = await response.json().catch(() => null);
    showError(
      typeof result?.code === "string" && staffAssignmentError(result.code)
        ? result.code
        : "unavailable",
    );
  }
  if (!response?.ok) showError("unavailable");

  revalidatePath(profilePath);
  const notice = !active
    ? "deactivated"
    : revision
      ? "reactivated"
      : "assigned";
  redirect(`${profilePath}?assignment=${notice}#assigned-services`);
}
