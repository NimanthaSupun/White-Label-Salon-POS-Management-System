import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";

export async function POST(request: Request) {
  const req = await readSessionRequest();
  if (!req.origin) return new Response(null, { status: 403 });
  const session = await getStaffSession(req);
  if (session.status !== "ready")
    return new Response("Sign in again.", { status: 401 });
  if (!session.capabilities.includes("finance:manage"))
    return new Response(null, { status: 403 });
  const query = new URL(request.url).searchParams;
  const format = query.get("format");
  if (format !== "pdf" && format !== "xlsx")
    return new Response(null, { status: 400 });
  const response = await sessionApiRequest(
    `reports/profit/export?${query}`,
    req,
    { method: "POST", csrfToken: session.csrfToken },
  );
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (!response?.ok)
    return new Response(
      response?.status === 413
        ? "More than 2,000 entries. Go back and choose a shorter period."
        : response?.status === 409
          ? "Figures changed. Return and refresh the report."
          : "Export unavailable. Go back and refresh your report.",
      { status: response?.status ?? 503, headers },
    );
  headers.set(
    "Content-Type",
    response.headers.get("content-type") ?? "application/octet-stream",
  );
  headers.set(
    "Content-Disposition",
    response.headers.get("content-disposition") ??
      'attachment; filename="profit.' + format + '"',
  );
  return new Response(response.body, { headers });
}
