import type { Metadata } from "next";
import Link from "next/link";
import { getWorkspaceSession } from "@/features/workspace/access";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Staff workspace | Salon POS" };
export const instant = false;

export default async function Workspace({
  searchParams,
}: PageProps<"/workspace">) {
  const [session, params] = await Promise.all([
    getWorkspaceSession(),
    searchParams,
  ]);
  if (session.status === "unavailable")
    return <WorkspaceUnavailable path="/workspace" />;

  const canEditSettings = session.capabilities.includes("settings:write");
  return (
    <WorkspaceShell
      section="overview"
      email={session.email}
      role={session.role}
      canEditSettings={canEditSettings}
    >
      <div className="workspace-heading">
        <h1>Overview</h1>
        <p>
          {canEditSettings
            ? "Manage how your salon appears in Salon POS."
            : "You’re signed in to the staff workspace."}
        </p>
      </div>
      {params.signOut === "unavailable" && (
        <p className="workspace-notice workspace-error" role="alert">
          Couldn’t sign out. Please try again.
        </p>
      )}
      {params.notice === "settings-access" && (
        <p className="workspace-notice" role="status">
          Only the salon owner can edit Salon Settings.
        </p>
      )}
      {canEditSettings && (
        <Link href="/workspace/settings" className="workspace-settings-link">
          <span>
            <strong>Salon settings</strong>
            <span>Update the salon name and brand colors.</span>
          </span>
          <span aria-hidden="true">→</span>
        </Link>
      )}
    </WorkspaceShell>
  );
}
