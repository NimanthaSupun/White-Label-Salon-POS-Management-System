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
  const canManageStaff = session.capabilities.includes("staff:manage");
  const canManageCustomers = session.capabilities.includes("customers:manage");
  const canReadCatalog = session.capabilities.includes("catalog:read");
  return (
    <WorkspaceShell
      section="overview"
      email={session.email}
      role={session.role}
      capabilities={session.capabilities}
    >
      <div className="workspace-heading">
        <h1>Overview</h1>
        <p>
          {canManageStaff
            ? "Manage your team, customers, and salon settings."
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
      {params.notice === "staff-access" && (
        <p className="workspace-notice" role="status">
          Only the salon owner can manage staff profiles.
        </p>
      )}
      {params.notice === "customers-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to the customer directory.
        </p>
      )}
      {params.notice === "catalog-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to the service catalog.
        </p>
      )}
      <div className="workspace-links">
        {canManageCustomers && (
          <Link href="/workspace/customers" className="workspace-settings-link">
            <span>
              <strong>Customers</strong>
              <span>Find and manage customer profiles.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canManageStaff && (
          <Link href="/workspace/staff" className="workspace-settings-link">
            <span>
              <strong>Staff</strong>
              <span>View and manage staff profiles.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canReadCatalog && (
          <Link href="/workspace/catalog" className="workspace-settings-link">
            <span>
              <strong>Service catalog</strong>
              <span>Browse service categories, durations, and prices.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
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
      </div>
    </WorkspaceShell>
  );
}
