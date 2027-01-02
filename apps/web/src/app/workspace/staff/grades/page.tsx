import Link from "next/link";
import {
  GradeEditor,
  GradeNotice,
  GradeRow,
  gradePath,
  type Grade,
} from "@/features/staff/grades";
import { staffAccess, readStaff } from "@/features/staff/staff-access";
import { staffPath } from "@/features/staff/staff";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const instant = false;
export const metadata = { title: "Staff grades | Salon POS" };
export default async function Grades({
  searchParams,
}: PageProps<"/workspace/staff/grades">) {
  const access = await staffAccess();
  if (!access) return <WorkspaceUnavailable path={gradePath} />;
  const result = await readStaff<Grade[]>("commissions/grades", access.request);
  if (result.status !== "ready")
    return <WorkspaceUnavailable path={gradePath} />;
  const active = result.data.filter((g) => !g.archived),
    archived = result.data.filter((g) => g.archived);
  return (
    <WorkspaceShell section="staff" {...access.session}>
      <Link className="staff-link staff-back" href={staffPath}>
        ← Staff directory
      </Link>
      <div className="workspace-heading">
        <h1>Staff grades</h1>
        <p>
          Group employees for commission rules. Assign a grade from each staff
          profile.
        </p>
      </div>
      <GradeNotice result={(await searchParams).gradeResult} />
      <div className="grid gap-5 lg:grid-cols-2 items-start">
        <section className="workspace-panel workspace-editor grid gap-4">
          <h2>New grade</h2>
          <GradeEditor />
          <p>
            Assigning a grade does not set a rate. Individual, item and category
            rules take priority over grade rules. The salon default applies
            last.
          </p>
          <Link
            className="staff-link"
            href="/workspace/commissions?view=SERVICE"
          >
            Service rules
          </Link>
          <Link
            className="staff-link"
            href="/workspace/commissions?view=RETAIL"
          >
            Retail rules
          </Link>
        </section>
        <section className="grid gap-3 min-w-0">
          <h2>Active grades · {active.length}</h2>
          {!active.length && (
            <p>Add your first grade to start grouping staff.</p>
          )}
          {active.map((g) => (
            <GradeRow grade={g} key={g.id} />
          ))}
          {archived.length > 0 && (
            <>
              <h2>Archived grades · {archived.length}</h2>
              {archived.map((g) => (
                <GradeRow grade={g} key={g.id} />
              ))}
            </>
          )}
        </section>
      </div>
    </WorkspaceShell>
  );
}
