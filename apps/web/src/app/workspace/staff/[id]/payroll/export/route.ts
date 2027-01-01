import { staffIdPattern } from "@/features/staff/staff";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
export async function POST(
  request: Request,
  ctx: RouteContext<"/workspace/staff/[id]/payroll/export">,
) {
  const { id } = await ctx.params;
  const draft = new URL(request.url).searchParams.get("draft");
  if (!draft || !staffIdPattern.test(id) || !staffIdPattern.test(draft))
    return new Response(null, { status: 400 });
  const req = await readSessionRequest();
  const session = await getStaffSession(req);
  if (
    !req.origin ||
    session.status !== "ready" ||
    !session.capabilities.includes("finance:manage")
  )
    return new Response(null, { status: 403 });
  const response = await sessionApiRequest(
    `staff/${id}/payroll/${draft}/pdf`,
    req,
    { method: "POST", csrfToken: session.csrfToken },
  );
  if (!response?.ok)
    return new Response("Draft unavailable.", {
      status: response?.status ?? 503,
    });
  return new Response(response.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        response.headers.get("content-disposition") ??
        'attachment; filename="payroll.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
