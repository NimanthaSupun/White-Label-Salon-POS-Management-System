"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  isStaffAccountRole,
  type StaffAccountRole,
} from "@/features/auth/roles";
import { sessionApiRequest } from "@/features/auth/session";
import { staffAccess } from "./staff-access";
import {
  staffIdPattern,
  staffPasswordError,
  staffPath,
  type StaffPasswordError,
} from "./staff";

type AccountFormState = {
  error?: string;
  email?: string;
  role?: StaffAccountRole;
};

function readPassword(form: FormData) {
  const password = form.get("password");
  if (typeof password !== "string" || [...password].length < 15)
    return { error: "short" } as const;
  if (Buffer.byteLength(password) > 1024) return { error: "long" } as const;
  if (password !== form.get("confirmPassword"))
    return { error: "mismatch" } as const;
  return { password };
}

export async function createStaffAccount(
  staffId: string,
  revision: string,
  _previous: AccountFormState,
  form: FormData,
): Promise<AccountFormState> {
  if (!staffIdPattern.test(staffId)) redirect(staffPath);
  const access = await staffAccess();
  if (!access)
    return { error: "Couldn’t verify your session. Please try again." };

  const email = form.get("email");
  const role = form.get("role");
  if (typeof email !== "string" || !email.trim() || email.length > 254)
    return { error: "Enter a valid sign-in email." };
  if (!isStaffAccountRole(role))
    return { email, error: "Choose a staff role." };
  const fields = { email, role };
  const { password, error } = readPassword(form);
  if (error) return { ...fields, error: staffPasswordError(error) };

  const response = await sessionApiRequest(
    `staff/${staffId}/account`,
    access.request,
    {
      method: "POST",
      body: JSON.stringify({ ...fields, password, revision }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    return {
      ...fields,
      error: "Couldn’t authorize this request. Reload and try again.",
    };
  if (response?.status === 404)
    return { ...fields, error: "This staff profile is no longer available." };
  if (response?.status === 409) {
    const conflict = await response.json().catch(() => null);
    switch (conflict?.code) {
      case "staff_account_email_taken":
        return { ...fields, error: "An account already uses this email." };
      case "staff_account_exists":
        return {
          ...fields,
          error:
            "This profile already has a sign-in account. Reload to see its details.",
        };
      case "staff_archived":
        return {
          ...fields,
          error:
            "This profile has been archived. Reload to see its current status.",
        };
      default:
        return {
          ...fields,
          error: "This profile changed. Reload it before creating the account.",
        };
    }
  }
  if (response?.status === 400)
    return { ...fields, error: "Check the sign-in email, role, and password." };
  if (!response?.ok)
    return {
      ...fields,
      error:
        "Couldn’t create the sign-in account. Check the profile before trying again.",
    };

  const profilePath = `${staffPath}/${staffId}`;
  revalidatePath(profilePath);
  redirect(`${profilePath}?accountCreated=1`);
}

export async function setStaffAccountAccess(
  staffId: string,
  revision: string,
  enabled: boolean,
): Promise<{ error?: string }> {
  if (!staffIdPattern.test(staffId)) redirect(staffPath);
  const access = await staffAccess();
  if (!access)
    return { error: "Couldn’t verify your session. Please try again." };

  const response = await sessionApiRequest(
    `staff/${staffId}/account`,
    access.request,
    {
      method: "PATCH",
      body: JSON.stringify({ revision, enabled }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    return {
      error: "You don’t have permission to change access for this account.",
    };
  if (response?.status === 404)
    return { error: "This sign-in account is no longer available." };
  if (response?.status === 400 || response?.status === 409)
    return {
      error: "Reload the profile to review the current sign-in status.",
    };
  if (!response?.ok)
    return {
      error:
        "Couldn’t change sign-in access. Check the account status before trying again.",
    };

  const profilePath = `${staffPath}/${staffId}`;
  revalidatePath(profilePath);
  redirect(
    `${profilePath}?accountAccess=${enabled ? "reactivated" : "suspended"}`,
  );
}

export async function resetStaffPassword(
  staffId: string,
  revision: string,
  form: FormData,
): Promise<void> {
  if (!staffIdPattern.test(staffId)) redirect(staffPath);
  const profilePath = `${staffPath}/${staffId}`;
  function showError(code: StaffPasswordError): never {
    redirect(`${profilePath}?passwordResetError=${code}`);
  }
  const access = await staffAccess();
  if (!access) showError("session");

  const { password, error } = readPassword(form);
  if (error) showError(error);
  const response = await sessionApiRequest(
    `staff/${staffId}/account/reset-password`,
    access.request,
    {
      method: "POST",
      body: JSON.stringify({ password, revision }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) showError("forbidden");
  if (response?.status === 404) showError("missing");
  if (response?.status === 409) showError("stale");
  if (response?.status === 400) {
    const result = await response.json().catch(() => null);
    showError(result?.code === "staff_password_reuse" ? "reuse" : "invalid");
  }
  if (!response?.ok) showError("unavailable");

  revalidatePath(profilePath);
  redirect(`${profilePath}?passwordReset=1`);
}
