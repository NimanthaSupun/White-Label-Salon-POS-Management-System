import { getSalonBranding } from "@/lib/salon-branding";

export async function GET() {
  const brand = await getSalonBranding();
  const icon = brand.status === "ready" && brand.favicon
    ? brand.favicon
    : "/default-icon.ico";
  return new Response(null, {
    status: 307,
    headers: { Location: icon, "Cache-Control": "no-store" },
  });
}
