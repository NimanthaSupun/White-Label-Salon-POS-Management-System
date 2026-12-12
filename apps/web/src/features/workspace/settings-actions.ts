"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import type { EditableBranding } from "./branding";

type SaveSettingsState = {
  error?: string;
  fields?: Omit<EditableBranding, "revision">;
};

export async function saveSalonSettings(
  _previous: SaveSettingsState,
  form: FormData,
): Promise<SaveSettingsState> {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable")
    return { error: "Couldn’t verify your session. Please try again." };
  if (!session.capabilities.includes("settings:write"))
    redirect("/workspace?notice=settings-access");

  const businessName = form.get("businessName");
  const primaryColor = form.get("primaryColor");
  const secondaryColor = form.get("secondaryColor");
  const revision = form.get("revision");
  if (
    typeof businessName !== "string" ||
    businessName.length > 200 ||
    typeof primaryColor !== "string" ||
    !/^#[a-f0-9]{6}$/i.test(primaryColor) ||
    typeof secondaryColor !== "string" ||
    !/^#[a-f0-9]{6}$/i.test(secondaryColor) ||
    typeof revision !== "string"
  )
    return { error: "Enter a salon name and two valid brand colors." };

  const fields = { businessName, primaryColor, secondaryColor };
  const response = await sessionApiRequest("admin/settings", request, {
    method: "PATCH",
    body: JSON.stringify({ ...fields, revision: revision || null }),
    csrfToken: session.csrfToken,
  });

  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    return {
      fields,
      error: "You couldn’t save these settings. Reload and try again.",
    };
  if (response?.status === 409)
    return {
      fields,
      error:
        "These settings changed since you opened the page. Reload to review the latest values before saving.",
    };
  if (response?.status === 400)
    return { fields, error: "Enter a salon name and two valid brand colors." };
  if (!response?.ok)
    return { fields, error: "Couldn’t save salon settings. Please try again." };

  for (const path of ["/", "/login", "/workspace", "/workspace/settings"])
    revalidatePath(path);
  redirect("/workspace/settings?saved=1");
}
