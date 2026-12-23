import "server-only";
import { brandImage } from "./brand-image";
import { cache } from "react";
import { connection } from "next/server";
import { salonApiUrl } from "./salon-api";

type BrandingResult =
  | {
      status: "ready";
      name: string;
      logo: string | null;
      favicon: string | null;
      primary: string;
      secondary: string;
    }
  | { status: "setup" | "unavailable" };

const hexColor = /^#[0-9a-f]{6}$/i;

export async function getSalonBranding(): Promise<BrandingResult> {
  const url = salonApiUrl("salon/settings");
  if (!url) return { status: "setup" };
  try {
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (response.status === 404) return { status: "setup" };
    if (!response.ok) return { status: "unavailable" };

    const data: unknown = await response.json();
    if (
      !data ||
      typeof data !== "object" ||
      !("businessName" in data) ||
      typeof data.businessName !== "string" ||
      !data.businessName.trim() ||
      !("primaryColor" in data) ||
      typeof data.primaryColor !== "string" ||
      !("secondaryColor" in data) ||
      typeof data.secondaryColor !== "string" ||
      !("logoUrl" in data) ||
      (data.logoUrl !== null && typeof data.logoUrl !== "string") ||
      !("faviconUrl" in data) ||
      (data.faviconUrl !== null && typeof data.faviconUrl !== "string")
    ) {
      return { status: "unavailable" };
    }

    return {
      status: "ready",
      name: data.businessName.trim(),
      logo: brandImage(data.logoUrl, "logo"),
      favicon: brandImage(data.faviconUrl, "favicon"),
      primary: hexColor.test(data.primaryColor) ? data.primaryColor : "#2563EB",
      secondary: hexColor.test(data.secondaryColor)
        ? data.secondaryColor
        : "#64748B",
    };
  } catch {
    return { status: "unavailable" };
  }
}

export const readSalonBranding = cache(async () => {
  await connection();
  return getSalonBranding();
});
