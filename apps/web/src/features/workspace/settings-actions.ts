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
  fields?: Omit<EditableBranding, "revision" | "logoUrl" | "faviconUrl">;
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
  const address = form.get("address");
  const phone = form.get("phone");
  const brNumber = form.get("brNumber");
  if (
    typeof address !== "string" ||
    address.length > 1000 ||
    typeof phone !== "string" ||
    phone.length > 32 ||
    typeof brNumber !== "string" ||
    brNumber.length > 100
  )
    return {
      error: "Check the receipt details and reload the page if needed.",
    };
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

  const fields = {
    businessName,
    primaryColor,
    secondaryColor,
    address,
    phone,
    brNumber,
  };
  const body = new FormData();
  for (const [key, value] of Object.entries({ ...fields, revision }))
    body.set(key, value);
  for (const [kind, remove] of [
    ["logo", "removeLogo"],
    ["favicon", "removeFavicon"],
  ]) {
    const file = form.get(kind);
    if (file instanceof File && file.name) {
      if (
        form.has(remove) ||
        file.size > 400 * 1024 ||
        !file.size ||
        !["image/png", "image/jpeg", "image/webp"].includes(file.type)
      )
        return {
          fields,
          error:
            "Choose a PNG, JPEG or WebP up to 400 KB. Remove or replace each image separately.",
        };
      body.set(kind, file);
    }
    if (form.has(remove)) body.set(remove, "yes");
  }
  const response = await sessionApiRequest("admin/settings", request, {
    method: "PATCH",
    body,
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
  if (response?.status === 400) {
    const data = await response.json().catch(() => null);
    return {
      fields,
      error:
        data?.code === "brand_image"
          ? "Choose a valid still PNG, JPEG or WebP up to 400 KB and 4096 pixels per side."
          : data?.code === "settings_phone"
            ? "Enter a Sri Lankan phone number or include the country code."
            : "Check the salon name, colors and receipt details. Remove any unsupported characters.",
    };
  }
  if (!response?.ok)
    return { fields, error: "Couldn’t save salon settings. Please try again." };

  revalidatePath("/", "layout");
  redirect("/workspace/settings?saved=1");
}
