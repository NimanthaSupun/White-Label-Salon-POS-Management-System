import { EmptyState } from "@/features/workspace/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import {
  readSuppliers,
  supplierAccess,
} from "@/features/suppliers/supplier-access";
import { searchSuppliers } from "@/features/suppliers/supplier-actions";
import {
  supplierDirectoryPath,
  supplierError,
  supplierSearchCookie,
  suppliersPath,
  type SupplierPage,
} from "@/features/suppliers/suppliers";
import { readWorkspaceState } from "@/features/workspace/browser-state";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Supplier directory | Salon POS" };
export const instant = false;

export default async function SupplierDirectory({
  searchParams,
}: PageProps<"/workspace/suppliers">) {
  const [access, query] = await Promise.all([supplierAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={suppliersPath} />;

  const status = query.status === "archived" ? "archived" : "active";
  const page =
    typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page)
      ? Number(query.page)
      : 1;
  const term =
    (await readWorkspaceState<string>(
      supplierSearchCookie,
      access.session.csrfToken,
    )) ?? "";
  const filters = new URLSearchParams({ status, q: term, page: String(page) });
  const result = await readSuppliers<SupplierPage>(
    `suppliers?${filters}`,
    access.request,
  );
  const error = supplierError(query.error);

  return (
    <WorkspaceShell section="suppliers" {...access.session}>
      <div className="workspace-heading catalog-heading">
        <h1>Supplier directory</h1>
        {access.canManage && (
          <Link href={`${suppliersPath}/new`} className="workspace-primary">
            Add supplier
          </Link>
        )}
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      <section
        className="workspace-panel catalog-directory"
        aria-label="Suppliers"
      >
        <nav className="catalog-tabs" aria-label="Supplier status">
          <Link
            href={supplierDirectoryPath("active")}
            aria-current={status === "active" ? "page" : undefined}
          >
            Active
          </Link>
          <Link
            href={supplierDirectoryPath("archived")}
            aria-current={status === "archived" ? "page" : undefined}
          >
            Archived
          </Link>
        </nav>
        <form
          action={searchSuppliers.bind(null, status)}
          className="catalog-search"
        >
          <div className="workspace-field">
            <label htmlFor="supplier-search">Search by supplier name</label>
            <input
              id="supplier-search"
              name="q"
              type="search"
              defaultValue={term}
              autoComplete="off"
              maxLength={80}
              key={term}
            />
          </div>
          <button type="submit" className="workspace-sign-out">
            Search
          </button>
          {term && (
            <button
              type="submit"
              className="catalog-link"
              name="clear"
              value="1"
            >
              Clear search
            </button>
          )}
        </form>
        {result.status === "ready" ? (
          <>
            {result.data.items.length ? (
              <ul className="catalog-list">
                {result.data.items.map((supplier) => (
                  <li key={supplier.id}>
                    <Link href={`${suppliersPath}/${supplier.id}`}>
                      <span className="catalog-list-name">
                        <strong>{supplier.name}</strong>
                        {supplier.phone && (
                          <span className="catalog-muted">
                            {supplier.phone}
                          </span>
                        )}
                      </span>
                      <span className="catalog-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState kind="suppliers">
                {term
                  ? "No suppliers match your search."
                  : page > 1
                    ? "No suppliers on this page."
                    : `No ${status} suppliers yet.`}
              </EmptyState>
            )}
            {(page > 1 || result.data.hasNext) && (
              <nav className="catalog-pagination" aria-label="Supplier pages">
                {page > 1 && (
                  <Link
                    className="catalog-link"
                    href={supplierDirectoryPath(status, page - 1)}
                  >
                    Previous
                  </Link>
                )}
                <span className="catalog-muted">Page {result.data.page}</span>
                {result.data.hasNext && (
                  <Link
                    className="catalog-link"
                    href={supplierDirectoryPath(status, page + 1)}
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <p role="alert">
            The supplier directory is temporarily unavailable. Try again.
          </p>
        )}
      </section>
    </WorkspaceShell>
  );
}
