import { getSalonBranding } from "@/lib/salon-branding";

export async function GET() {
  const result = await getSalonBranding();
  const brand = result.status === "ready" ? result : null;
  return Response.json({
    name: brand?.name ?? "Salon POS",
    start_url: "/workspace",
    theme_color: brand?.primary,
    icons: [{ src: brand?.favicon ?? brand?.logo ?? "/default-icon.ico" }],
  }, {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" },
  });
}
