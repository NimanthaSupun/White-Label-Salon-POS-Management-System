import { getSalonBranding } from "@/lib/salon-branding";

export async function GET() {
  const result = await getSalonBranding();
  const brand = result.status === "ready" ? result : null;
  const name = brand?.name ?? "Salon POS";
  return Response.json(
    {
      id: "/workspace",
      name,
      short_name: Array.from(name).slice(0, 20).join(""),
      start_url: "/workspace",
      scope: "/",
      display: "standalone",
      background_color: "#fbf7f7",
      theme_color: brand?.primary ?? "#ad0b10",
      icons: [192, 512].map((size) => ({
        src: "/app-icon/" + size,
        sizes: size + "x" + size,
        type: "image/png",
        purpose: "any",
      })),
    },
    {
      headers: {
        "Content-Type": "application/manifest+json",
        "Cache-Control": "no-store",
      },
    },
  );
}
