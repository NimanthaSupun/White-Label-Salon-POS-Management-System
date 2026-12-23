import { salonApiUrl } from "@/lib/salon-api";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/brand/[name]">,
) {
  const { name } = await params;
  if (!/^(logo|favicon)-[a-f0-9]{64}\.png$/.test(name))
    return new Response(null, { status: 404 });
  const url = salonApiUrl("salon/settings/images/" + name);
  if (!url) return new Response(null, { status: 503 });
  try {
    const result = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (result.status === 404) return new Response(null, { status: 404 });
    if (!result.ok || result.headers.get("content-type") !== "image/png")
      return new Response(null, { status: 502 });
    return new Response(result.body, {
      headers: {
        "Content-Type": "image/png",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-cache",
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
