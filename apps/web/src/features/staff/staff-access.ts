import "server-only";
import { redirect } from "next/navigation";
import {
  readSessionRequest,
  getStaffSession,
  sessionApiRequest,
} from "@/features/auth/session";

export async function staffAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  if (!session.capabilities.includes("staff:manage"))
    redirect("/workspace?notice=staff-access");
  return { request, session };
}

export async function readStaff<T>(
  path: "commissions/grades" | `staff?${string}` | `staff/${string}`,
  request: Awaited<ReturnType<typeof readSessionRequest>>,
) {
  const response = await sessionApiRequest(path, request);
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=staff-access");
  if (response?.status === 404) return { status: "missing" } as const;
  if (response?.ok) {
    try {
      return { status: "ready", data: (await response.json()) as T } as const;
    } catch {
      // The API did not return a usable response.
    }
  }
  return { status: "unavailable" } as const;
}
