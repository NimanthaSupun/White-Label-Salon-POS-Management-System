import "server-only";
import { brandImage } from "@/lib/brand-image";
import { readSessionRequest, sessionApiRequest } from "@/features/auth/session";

export type EditableBranding = {
  logoUrl: string | null;
  faviconUrl: string | null;
  businessName: string;
  primaryColor: string;
  secondaryColor: string;
  address: string | null;
  phone: string | null;
  brNumber: string | null;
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
      [branding.address, branding.phone, branding.brNumber].every(
        (value) => value === null || typeof value === "string",
      ) &&
      (branding.revision === null || typeof branding.revision === "string")
    ) {
      const {
        businessName,
        primaryColor,
        secondaryColor,
        address,
        phone,
        brNumber,
        revision,
      } = branding as EditableBranding;
      return {
        status: "ready",
        branding: {
          logoUrl: brandImage(branding.logoUrl, "logo"),
          faviconUrl: brandImage(branding.faviconUrl, "favicon"),
          businessName,
          primaryColor,
          secondaryColor,
          address,
          phone,
          brNumber,
          revision,
        },
      } as const;
    }
  }

  return { status: "unavailable" } as const;
}
