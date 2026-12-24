import { createElement } from "react";
import { ImageResponse } from "next/og";
import { getSalonBranding } from "@/lib/salon-branding";

export async function GET(
  _: Request,
  { params }: RouteContext<"/app-icon/[size]">,
) {
  const { size } = await params;
  if (!["180", "192", "512"].includes(size))
    return new Response(null, { status: 404 });
  const width = Number(size);
  const brand = await getSalonBranding();
  const color = brand.status === "ready" ? brand.primary : "#ad0b10";
  const letter =
    brand.status === "ready"
      ? brand.name.match(/[a-z0-9]/i)?.[0]?.toUpperCase()
      : "S";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return new ImageResponse(
    createElement(
      "div",
      {
        style: {
          width,
          height: width,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          background: color,
          color: r * 299 + g * 587 + b * 114 > 145000 ? "#171111" : "white",
          fontSize: width * 0.58,
          fontWeight: 700,
        },
      },
      letter ?? "S",
    ),
    { width, height: width, headers: { "Cache-Control": "no-store" } },
  );
}
