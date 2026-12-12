"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { staffAccess } from "./staff-access";
import { staffIdPattern, staffPath, type StaffFormState } from "./staff";

async function writeStaff(
  path: "staff" | `staff/${string}`,
  method: "POST" | "PATCH",
  body: Record<string, unknown>,
): Promise<string | null> {
  const access = await staffAccess();
  if (!access) return "Couldn’t verify your session. Please try again.";
  const response = await sessionApiRequest(path, access.request, {
    method,
    body: JSON.stringify(body),
    csrfToken: access.session.csrfToken,
  });

  if (response?.ok) return null;
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    return "You couldn’t save this profile. Reload the page and try again.";
  if (response?.status === 404)
    return "This staff profile is no longer available.";
  if (response?.status === 409) {
    const conflict = await response.json().catch(() => null);
    if (conflict?.code === "staff_code_taken")
      return "This employee code is already in use.";
    return "This profile changed since you opened it. Reload the page to review the latest version.";
  }
  if (response?.status === 400)
    return "Check the profile details and enter a valid hire date.";
  return "Couldn’t save the staff profile. Please try again.";
}

export async function saveStaff(
  id: string | null,
  revision: string | null,
  _previous: StaffFormState,
  form: FormData,
): Promise<StaffFormState> {
  if (id && !staffIdPattern.test(id)) redirect(staffPath);
  const displayName = form.get("displayName");
  const employeeCode = form.get("employeeCode");
  const phone = form.get("phone");
  const hiredOn = form.get("hiredOn");
  if (
    typeof displayName !== "string" ||
    displayName.length > 320 ||
    typeof employeeCode !== "string" ||
    employeeCode.length > 80 ||
    typeof phone !== "string" ||
    phone.length > 64 ||
    typeof hiredOn !== "string" ||
    hiredOn.length > 10
  )
    return { error: "Check the profile details and try again." };

  const fields = {
    displayName,
    employeeCode,
    phone,
    hiredOn,
    canTakeBookings: form.get("canTakeBookings") === "on",
  };
  const error = await writeStaff(
    id ? `staff/${id}` : "staff",
    id ? "PATCH" : "POST",
    id ? { ...fields, revision } : fields,
  );
  if (error) return { fields, error };
  revalidatePath(staffPath);
  redirect(id ? `${staffPath}/${id}?saved=1` : `${staffPath}?created=1`);
}

export async function archiveStaff(
  id: string,
  revision: string,
): Promise<StaffFormState> {
  if (!staffIdPattern.test(id)) redirect(staffPath);
  const error = await writeStaff(`staff/${id}/archive`, "POST", { revision });
  if (error) return { error };
  revalidatePath(staffPath);
  redirect(`${staffPath}?status=archived&archived=1`);
}
