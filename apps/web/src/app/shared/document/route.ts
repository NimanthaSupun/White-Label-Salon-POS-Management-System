import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";

export async function POST(request: Request) {
  const session = await readSessionRequest();
  if (
    !session.origin ||
    request.headers.get("content-type") !== "application/json"
  )
    return new Response(null, { status: 403 });
  const data = await request.json().catch(() => null);
  const kind: unknown = data?.kind,
    operation: unknown = data?.operation;
  if (
    (kind !== "receipt" && kind !== "payslip") ||
    (operation !== "manage" && operation !== "open")
  )
    return new Response(null, { status: 400 });
  let csrfToken;
  if (kind === "payslip" || operation === "manage") {
    const auth = await getStaffSession(session);
    if (auth.status !== "ready")
      return new Response(null, {
        status: auth.status === "unavailable" ? 503 : 401,
      });
    csrfToken = auth.csrfToken;
  }
  const result = await sessionApiRequest(
    `documents/${kind}/${operation}`,
    session,
    {
      method: "POST",
      csrfToken,
      body: JSON.stringify(
        operation === "open"
          ? { token: data.token }
          : { id: data.id, action: data.action, confirmed: data.confirmed },
      ),
    },
  );
  if (!result?.ok) return new Response(null, { status: result?.status ?? 503 });
  const pdf = kind === "payslip" && operation === "open";
  return new Response(result.body, {
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Type": pdf ? "application/pdf" : "application/json",
      ...(pdf
        ? { "Content-Disposition": 'attachment; filename="payslip.pdf"' }
        : {}),
    },
  });
}
