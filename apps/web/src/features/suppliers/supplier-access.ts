import "server-only";

import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";

export async function supplierAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  if (!session.capabilities.includes("suppliers:read"))
    redirect("/workspace?notice=suppliers-access");
  return {
    request,
    session,
    canManage: session.capabilities.includes("suppliers:manage"),
  };
}

export async function readSuppliers<T>(
  path: `suppliers?${string}` | `suppliers/${string}`,
  request: Awaited<ReturnType<typeof readSessionRequest>>,
) {
  const response = await sessionApiRequest(path, request);
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=suppliers-access");
  if (response?.status === 404) return { status: "missing" } as const;
  const data = response?.ok
    ? ((await response.json().catch(() => null)) as T | null)
    : null;
  return data
    ? ({ status: "ready", data } as const)
    : ({ status: "unavailable" } as const);
}
