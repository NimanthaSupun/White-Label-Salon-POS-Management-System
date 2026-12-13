import "server-only";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import type { OpeningHours } from "./opening-hours";

export async function openingHoursAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  if (!session.capabilities.includes("settings:write"))
    redirect("/workspace?notice=settings-access");
  return { request, session };
}

export async function readOpeningHours(
  request: Awaited<ReturnType<typeof readSessionRequest>>,
) {
  const response = await sessionApiRequest("admin/business-hours", request);
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=settings-access");
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as OpeningHours | null;
}
