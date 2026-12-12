import type { Metadata } from "next";
import Link from "next/link";
import { staffAccess } from "@/features/staff/staff-access";
import { StaffForm } from "@/features/staff/staff-form";
import { staffPath } from "@/features/staff/staff";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Add staff | Salon POS" };
export const instant = false;

export default async function AddStaff() {
  const access = await staffAccess();
  if (!access) return <WorkspaceUnavailable path={`${staffPath}/new`} />;
  return (
    <WorkspaceShell section="staff" {...access.session}>
      <Link href={staffPath} className="staff-link staff-back">
        ← Staff directory
      </Link>
      <div className="workspace-heading">
        <h1>Add staff</h1>
        <p>
          Create a staff profile for your salon. Sign-in access is managed
          separately.
        </p>
      </div>
      <StaffForm />
    </WorkspaceShell>
  );
}
