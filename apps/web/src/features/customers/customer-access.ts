import "server-only";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";

export async function customerAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  if (!session.capabilities.includes("customers:manage"))
    redirect("/workspace?notice=customers-access");
  return { request, session };
}

export async function readCustomers<T>(
  path: `customers?${string}` | `customers/${string}`,
  request: Awaited<ReturnType<typeof readSessionRequest>>,
) {
  const response = await sessionApiRequest(path, request);
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=customers-access");
  if (response?.status === 404) return { status: "missing" } as const;
  if (response?.ok) {
    try {
      return { status: "ready", data: (await response.json()) as T } as const;
    } catch {
      // An incomplete API response cannot be used for the directory.
    }
  }
  return { status: "unavailable" } as const;
}
