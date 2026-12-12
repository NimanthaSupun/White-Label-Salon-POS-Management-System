import "server-only";
import { redirect } from "next/navigation";
import { getStaffSession } from "@/features/auth/session";

export async function getWorkspaceSession() {
  const session = await getStaffSession();
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  return session;
}
