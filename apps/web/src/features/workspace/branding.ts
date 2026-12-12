import "server-only";
import { readSessionRequest, sessionApiRequest } from "@/features/auth/session";

export type EditableBranding = {
  businessName: string;
  primaryColor: string;
  secondaryColor: string;
  revision: string | null;
};

export async function getEditableBranding() {
  const response = await sessionApiRequest(
    "admin/settings",
    await readSessionRequest(),
  );
  if (response?.status === 401) return { status: "expired" } as const;
  if (response?.status === 403) return { status: "forbidden" } as const;

  if (response?.ok) {
    const branding = await response.json().catch(() => null);
    if (
      typeof branding?.businessName === "string" &&
      typeof branding.primaryColor === "string" &&
      /^#[a-f0-9]{6}$/i.test(branding.primaryColor) &&
      typeof branding.secondaryColor === "string" &&
      /^#[a-f0-9]{6}$/i.test(branding.secondaryColor) &&
      (branding.revision === null || typeof branding.revision === "string")
    ) {
      const { businessName, primaryColor, secondaryColor, revision } =
        branding as EditableBranding;
      return {
        status: "ready",
        branding: { businessName, primaryColor, secondaryColor, revision },
      } as const;
    }
  }

  return { status: "unavailable" } as const;
}
