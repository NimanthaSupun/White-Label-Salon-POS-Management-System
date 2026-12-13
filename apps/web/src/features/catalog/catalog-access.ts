import "server-only";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";

export async function catalogAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  if (!session.capabilities.includes("catalog:read"))
    redirect("/workspace?notice=catalog-access");
  return {
    request,
    session,
    canManage: session.capabilities.includes("catalog:manage"),
  };
}

export async function readCatalog<T>(
  path: `catalog/${string}`,
  request: Awaited<ReturnType<typeof readSessionRequest>>,
) {
  const response = await sessionApiRequest(path, request);
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=catalog-access");
  if (response?.status === 404) return { status: "missing" } as const;
  if (response?.ok) {
    try {
      return { status: "ready", data: (await response.json()) as T } as const;
    } catch {
      // Treat an incomplete response as an unavailable catalog.
    }
  }
  return { status: "unavailable" } as const;
}
