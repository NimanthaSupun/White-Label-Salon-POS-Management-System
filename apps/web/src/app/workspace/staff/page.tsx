import type { Metadata } from "next";
import Link from "next/link";
import { readStaff, staffAccess } from "@/features/staff/staff-access";
import { staffPath, type StaffList } from "@/features/staff/staff";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Staff directory | Salon POS" };
export const instant = false;

export default async function StaffDirectory({
  searchParams,
}: PageProps<"/workspace/staff">) {
  const [access, params] = await Promise.all([staffAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={staffPath} />;
  const status = params.status === "archived" ? "archived" : "active";
  const search =
    typeof params.q === "string"
      ? Array.from(params.q.trim().replace(/[\p{Cc}\p{Cs}]/gu, ""))
          .slice(0, 80)
          .join("")
      : "";
  const page =
    typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page)
      ? Number(params.page)
      : 1;

  function filters(filterStatus: string, filterPage = 1) {
    const query = new URLSearchParams({ status: filterStatus });
    if (search) query.set("q", search);
    if (filterPage > 1) query.set("page", String(filterPage));
    return query;
  }

  const query = filters(status, page);
  const result = await readStaff<StaffList>(`staff?${query}`, access.request);

  return (
    <WorkspaceShell section="staff" {...access.session}>
      <div className="workspace-heading staff-heading">
        <div>
          <h1>Staff directory</h1>
          <p>Manage your team’s profiles and booking eligibility.</p>
        </div>
        <Link className="staff-link" href={staffPath + "/grades"}>
          Staff grades
        </Link>
        <Link href={`${staffPath}/new`} className="workspace-primary">
          Add staff
        </Link>
      </div>
      {params.created === "1" && (
        <p className="workspace-notice" role="status">
          Staff profile added.
        </p>
      )}
      {params.archived === "1" && (
        <p className="workspace-notice" role="status">
          Staff profile archived.
        </p>
      )}
      <section
        className="workspace-panel staff-directory"
        aria-label="Staff profiles"
      >
        <nav className="staff-filters" aria-label="Profile status">
          <Link
            href={`${staffPath}?${filters("active")}`}
            aria-current={status === "active" ? "page" : undefined}
          >
            Active
          </Link>
          <Link
            href={`${staffPath}?${filters("archived")}`}
            aria-current={status === "archived" ? "page" : undefined}
          >
            Archived
          </Link>
        </nav>
        <form action={staffPath} method="get" className="staff-search">
          <input type="hidden" name="status" value={status} />
          <div className="workspace-field">
            <label htmlFor="staff-search">
              Search by name or employee code
            </label>
            <input
              id="staff-search"
              name="q"
              type="search"
              maxLength={80}
              defaultValue={search}
              key={search}
            />
          </div>
          <button type="submit" className="workspace-sign-out">
            Search
          </button>
          {search && (
            <Link className="staff-link" href={`${staffPath}?status=${status}`}>
              Clear search
            </Link>
          )}
        </form>
        {result.status !== "ready" ? (
          <div className="staff-empty">
            <p role="alert">The staff directory is temporarily unavailable.</p>
            <Link className="staff-link" href={`${staffPath}?${query}`}>
              Try again
            </Link>
          </div>
        ) : (
          <>
            {result.data.items.length === 0 ? (
              <p className="staff-empty">
                {search
                  ? "No profiles match your search."
                  : page > 1
                    ? "No profiles on this page."
                    : `No ${status} staff profiles yet.`}
              </p>
            ) : (
              <ul className="staff-list">
                {result.data.items.map((profile) => (
                  <li key={profile.id}>
                    <Link href={`${staffPath}/${profile.id}`}>
                      <span className="staff-identity">
                        <strong>{profile.displayName}</strong>
                        <span>
                          {profile.employeeCode}
                          {profile.grade ? " · " + profile.grade.name : ""}
                        </span>
                      </span>
                      {status === "active" && (
                        <span className="staff-bookings">
                          {profile.canTakeBookings
                            ? "Can take bookings"
                            : "Bookings disabled"}
                        </span>
                      )}
                      <span className="staff-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {(page > 1 || result.data.hasNext) && (
              <nav
                className="staff-pagination"
                aria-label="Staff directory pages"
              >
                {page > 1 && (
                  <Link
                    className="staff-link"
                    href={`${staffPath}?${filters(status, page - 1)}`}
                  >
                    Previous
                  </Link>
                )}
                <span>Page {result.data.page}</span>
                {result.data.hasNext && (
                  <Link
                    className="staff-link"
                    href={`${staffPath}?${filters(status, page + 1)}`}
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
      </section>
    </WorkspaceShell>
  );
}
