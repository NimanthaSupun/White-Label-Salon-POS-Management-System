import "server-only";

type BrandingResult =
  | { status: "ready"; name: string; primary: string; secondary: string }
  | { status: "setup" | "unavailable" };

const hexColor = /^#[0-9a-f]{6}$/i;

export async function getSalonBranding(): Promise<BrandingResult> {
  const baseUrl = process.env.API_BASE_URL?.trim();
  if (!baseUrl) return { status: "setup" };

  try {
    const url = new URL(`${baseUrl.replace(/\/+$/, "")}/salon/settings`);
    if (!["http:", "https:"].includes(url.protocol)) {
      return { status: "setup" };
    }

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
      primary: hexColor.test(data.primaryColor) ? data.primaryColor : "#2563EB",
      secondary: hexColor.test(data.secondaryColor) ? data.secondaryColor : "#64748B",
    };
  } catch {
    return { status: "unavailable" };
  }
}
