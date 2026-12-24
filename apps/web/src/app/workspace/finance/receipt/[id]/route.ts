import { readSessionRequest, sessionApiRequest } from "@/features/auth/session";
export async function GET(
  _: Request,
  { params }: RouteContext<"/workspace/finance/receipt/[id]">,
) {
  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id)) return new Response(null, { status: 404 });
  const response = await sessionApiRequest(
    `expenses/${id}/receipt`,
    await readSessionRequest(),
  );
  return new Response(response?.ok ? response.body : null, {
    status: response?.status ?? 503,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
