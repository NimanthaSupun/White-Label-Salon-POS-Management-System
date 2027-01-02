import { StaffGrade, type Grade } from "@/features/staff/grades";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { roleLabels } from "@/features/auth/roles";
import { readStaff, staffAccess } from "@/features/staff/staff-access";
import {
  StaffAccountAccessForm,
  StaffAccountForm,
  StaffPasswordResetForm,
} from "@/features/staff/staff-account-form";
import { StaffAssignmentsPanel } from "@/features/staff/staff-assignments-panel";
import type { StaffServiceAssignments } from "@/features/staff/staff-assignments";
import { StaffSchedulePanel } from "@/features/staff/staff-schedule-panel";
import type { StaffHours } from "@/features/staff/staff-schedule";
import { ArchiveStaffForm, StaffForm } from "@/features/staff/staff-form";
import {
  staffIdPattern,
  staffPasswordError,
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
  const [grades, result, serviceAssignments, workingHours] = await Promise.all([
    readStaff<Grade[]>("commissions/grades", access.request),
    readStaff<StaffProfile>(`staff/${id}`, access.request),
    readStaff<StaffServiceAssignments>(`staff/${id}/services`, access.request),
    readStaff<StaffHours>(`staff/${id}/schedule`, access.request),
  ]);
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
      {profile && (
        <Link className="staff-link staff-back" href={path + "/attendance"}>
          Attendance and leave
        </Link>
      )}
      {profile && access.session.capabilities.includes("finance:manage") && (
        <Link className="staff-link staff-back" href={path + "/debts"}>
          Salary advances and loans
        </Link>
      )}
      {profile && access.session.capabilities.includes("finance:manage") && (
        <Link className="staff-link staff-back" href={path + "/payroll"}>
          Payroll review
        </Link>
      )}
      {query.saved === "1" && profile && (
        <p className="workspace-notice" role="status">
          Staff profile saved.
        </p>
      )}
      {query.accountCreated === "1" && profile?.account && (
        <p className="workspace-notice" role="status">
          Sign-in account created and linked to this profile.
        </p>
      )}
      {profile ? (
        <div className="staff-profile">
          {profile.archivedAt ? (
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
            </dl>
          ) : (
            <StaffForm key={profile.revision} profile={profile} />
          )}
          <StaffGrade
            profile={profile}
            grades={grades.status === "ready" ? grades.data : undefined}
            result={query.gradeResult}
          />
          <StaffAssignmentsPanel
            staffId={profile.id}
            archived={Boolean(profile.archivedAt)}
            canTakeBookings={profile.canTakeBookings}
            data={
              serviceAssignments.status === "ready"
                ? serviceAssignments.data
                : undefined
            }
            notice={query.assignment}
            errorCode={query.assignmentError}
          />
          <StaffSchedulePanel
            staffId={profile.id}
            archived={Boolean(profile.archivedAt)}
            data={
              workingHours.status === "ready" ? workingHours.data : undefined
            }
            notice={query.hours}
            errorCode={query.hoursError}
          />
          <section
            className="workspace-panel staff-account staff-details"
            aria-labelledby="staff-account-heading"
          >
            <h2 id="staff-account-heading">Sign-in account</h2>
            {profile.account ? (
              <>
                {query.passwordReset === "1" && (
                  <p className="workspace-notice" role="status">
                    Password reset. Existing sessions were revoked.
                  </p>
                )}
                {query.accountAccess === "suspended" &&
                  !profile.account.enabled && (
                    <p className="workspace-notice" role="status">
                      Account suspended. Existing sessions were revoked.
                    </p>
                  )}
                {query.accountAccess === "reactivated" &&
                  profile.account.enabled && (
                    <p className="workspace-notice" role="status">
                      Account reactivated. The staff member can sign in again.
                    </p>
                  )}
                <dl className="staff-fields">
                  <div>
                    <dt>Sign-in email</dt>
                    <dd>{profile.account.email}</dd>
                  </div>
                  <div>
                    <dt>Role</dt>
                    <dd>
                      {roleLabels[profile.account.role] ?? profile.account.role}
                    </dd>
                  </div>
                  <div>
                    <dt>Sign-in status</dt>
                    <dd>{profile.account.enabled ? "Enabled" : "Suspended"}</dd>
                  </div>
                </dl>
                {profile.account.role !== "OWNER" &&
                  profile.account.revision && (
                    <>
                      <StaffAccountAccessForm
                        key={profile.account.revision}
                        id={profile.id}
                        revision={profile.account.revision}
                        enabled={profile.account.enabled}
                      />
                      <StaffPasswordResetForm
                        key={`password-${profile.account.revision}`}
                        id={profile.id}
                        revision={profile.account.revision}
                        error={staffPasswordError(query.passwordResetError)}
                      />
                    </>
                  )}
              </>
            ) : profile.hasLogin ? (
              <p className="staff-account-help">
                A sign-in account is linked to this profile.
              </p>
            ) : profile.archivedAt ? (
              <p className="staff-account-help">
                No sign-in account is linked to this profile.
              </p>
            ) : (
              <StaffAccountForm
                key={profile.revision}
                id={profile.id}
                revision={profile.revision}
              />
            )}
          </section>
          {!profile.archivedAt && (
            <ArchiveStaffForm
              key={`archive-${profile.revision}`}
              profile={profile}
            />
          )}
        </div>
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
