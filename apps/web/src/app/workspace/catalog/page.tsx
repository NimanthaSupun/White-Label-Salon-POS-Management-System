import type { Metadata } from "next";
import Link from "next/link";
import { catalogAccess, readCatalog } from "@/features/catalog/catalog-access";
import {
  catalogError,
  catalogListPath,
  catalogPath,
  formatCatalogPrice,
  type CatalogPage,
  type CatalogService,
  type Category,
} from "@/features/catalog/catalog";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Service catalog | Salon POS" };
export const instant = false;

export default async function Catalog({
  searchParams,
}: PageProps<"/workspace/catalog">) {
  const [access, params] = await Promise.all([catalogAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={catalogPath} />;

  const kind = params.view === "categories" ? "categories" : "services";
  const status = params.status === "inactive" ? "inactive" : "active";
  const page =
    typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page)
      ? Number(params.page)
      : 1;
  const search =
    typeof params.q === "string"
      ? Array.from(params.q.trim().replace(/[\p{Cc}\p{Cs}]/gu, ""))
          .slice(0, 80)
          .join("")
      : "";
  const filters = new URLSearchParams({
    status,
    page: String(page),
    q: search,
  });
  const result = await readCatalog<
    CatalogPage<Category | CatalogService> & { currency?: string }
  >(`catalog/${kind}?${filters}`, access.request);
  const error = catalogError(params.error);

  return (
    <WorkspaceShell section="catalog" {...access.session}>
      <div className="workspace-heading catalog-heading">
        <div>
          <h1>Service catalog</h1>
          <p>Browse treatment categories, durations, and prices.</p>
        </div>
        {access.canManage && (
          <Link
            href={`${catalogPath}/${kind}/new`}
            className="workspace-primary"
          >
            {kind === "categories" ? "Add category" : "Add service"}
          </Link>
        )}
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      <nav className="catalog-tabs" aria-label="Catalog views">
        <Link
          href={catalogListPath("services")}
          aria-current={kind === "services" ? "page" : undefined}
        >
          Services
        </Link>
        <Link
          href={catalogListPath("categories")}
          aria-current={kind === "categories" ? "page" : undefined}
        >
          Categories
        </Link>
      </nav>
      <section
        className="workspace-panel catalog-directory"
        aria-label={kind === "categories" ? "Categories" : "Services"}
      >
        <nav className="catalog-tabs" aria-label="Catalog status">
          <Link
            href={catalogListPath(kind, "active", search)}
            aria-current={status === "active" ? "page" : undefined}
          >
            Active
          </Link>
          <Link
            href={catalogListPath(kind, "inactive", search)}
            aria-current={status === "inactive" ? "page" : undefined}
          >
            Inactive
          </Link>
        </nav>
        <form action={catalogPath} method="get" className="catalog-search">
          {kind === "categories" && (
            <input type="hidden" name="view" value="categories" />
          )}
          {status === "inactive" && (
            <input type="hidden" name="status" value="inactive" />
          )}
          <div className="workspace-field">
            <label htmlFor="catalog-search">
              {kind === "categories"
                ? "Search by category name"
                : "Search by name or code"}
            </label>
            <input
              id="catalog-search"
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
            <Link className="catalog-link" href={catalogListPath(kind, status)}>
              Clear search
            </Link>
          )}
        </form>
        {result.status === "ready" ? (
          <>
            {result.data.items.length ? (
              <ul className="catalog-list">
                {result.data.items.map((entry) => (
                  <li key={entry.id}>
                    <Link href={`${catalogPath}/${kind}/${entry.id}`}>
                      <span className="catalog-list-name">
                        <strong>{entry.name}</strong>
                        <span className="catalog-muted">
                          {"priceMode" in entry
                            ? `${entry.categoryName} · ${entry.code} · ${entry.durationMinutes} min`
                            : `Sort order ${entry.sortOrder}`}
                        </span>
                      </span>
                      {"priceMode" in entry && (
                        <span className="catalog-list-price">
                          <strong>
                            {formatCatalogPrice(
                              result.data.currency ?? "LKR",
                              entry.basePrice,
                            )}
                          </strong>
                          <span className="catalog-muted">
                            {entry.priceMode === "VARIABLE"
                              ? "Variable base price"
                              : "Fixed price"}
                          </span>
                        </span>
                      )}
                      <span className="catalog-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="catalog-muted">
                {search
                  ? "No entries match your search."
                  : page > 1
                    ? "No entries on this page."
                    : `No ${status} ${kind} yet.`}
              </p>
            )}
            {(page > 1 || result.data.hasNext) && (
              <nav className="catalog-pagination" aria-label="Catalog pages">
                {page > 1 && (
                  <Link
                    className="catalog-link"
                    href={catalogListPath(kind, status, search, page - 1)}
                  >
                    Previous
                  </Link>
                )}
                <span className="catalog-muted">Page {result.data.page}</span>
                {result.data.hasNext && (
                  <Link
                    className="catalog-link"
                    href={catalogListPath(kind, status, search, page + 1)}
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <div>
            <p role="alert">The service catalog is temporarily unavailable.</p>
            <Link
              className="catalog-link"
              href={catalogListPath(kind, status, search, page)}
            >
              Try again
            </Link>
          </div>
        )}
      </section>
    </WorkspaceShell>
  );
}
