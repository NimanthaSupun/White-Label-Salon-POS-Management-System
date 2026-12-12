import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readStaff, staffAccess } from "@/features/staff/staff-access";
import { ArchiveStaffForm, StaffForm } from "@/features/staff/staff-form";
import {
  staffIdPattern,
  staffPath,
  type StaffProfile,
} from "@/features/staff/staff";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Staff profile | Salon POS" };
export const instant = false;

export default async function StaffDetails({
  params,
  searchParams,
}: PageProps<"/workspace/staff/[id]">) {
  const [access, { id }, query] = await Promise.all([
    staffAccess(),
    params,
    searchParams,
  ]);
  if (!staffIdPattern.test(id)) notFound();
  const path = `${staffPath}/${id}` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  const result = await readStaff<StaffProfile>(`staff/${id}`, access.request);
  const profile = result.status === "ready" ? result.data : null;

  return (
    <WorkspaceShell section="staff" {...access.session}>
      <Link
        href={profile?.archivedAt ? `${staffPath}?status=archived` : staffPath}
        className="staff-link staff-back"
      >
        ← Staff directory
      </Link>
      <div className="workspace-heading staff-profile-heading">
        <h1>{profile?.displayName ?? "Staff profile"}</h1>
        {profile && (
          <p>
            {profile.archivedAt
              ? "Archived staff profile"
              : "Edit staff profile"}
          </p>
        )}
      </div>
      {query.saved === "1" && profile && (
        <p className="workspace-notice" role="status">
          Staff profile saved.
        </p>
      )}
      {profile ? (
        profile.archivedAt ? (
          <dl className="workspace-panel staff-fields staff-details">
            <div>
              <dt>Employee code</dt>
              <dd>{profile.employeeCode}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{profile.phone ?? "—"}</dd>
            </div>
            <div>
              <dt>Hire date</dt>
              <dd>{profile.hiredOn ?? "—"}</dd>
            </div>
            <div>
              <dt>Linked sign-in account</dt>
              <dd>{profile.hasLogin ? "Yes" : "No"}</dd>
            </div>
          </dl>
        ) : (
          <div className="staff-profile">
            <StaffForm key={profile.revision} profile={profile} />
            <ArchiveStaffForm
              key={`archive-${profile.revision}`}
              profile={profile}
            />
          </div>
        )
      ) : (
        <div className="workspace-panel staff-empty">
          <p role="alert">
            {result.status === "missing"
              ? "Staff profile not found."
              : "The staff profile is temporarily unavailable."}
          </p>
          {result.status === "unavailable" && (
            <Link className="staff-link" href={path}>
              Try again
            </Link>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}
