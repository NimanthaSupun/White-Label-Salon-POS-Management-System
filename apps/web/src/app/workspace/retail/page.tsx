import type { Metadata } from "next";
import Link from "next/link";
import { catalogAccess, readCatalog } from "@/features/catalog/catalog-access";
import {
  formatCatalogPrice,
  readCatalogFilters,
  type CatalogPage,
} from "@/features/catalog/catalog";
import {
  retailEndpoints,
  retailError,
  retailListPath,
  retailPath,
  type ProductCategory,
  type RetailProduct,
} from "@/features/retail/retail";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Retail catalog | Salon POS" };
export const instant = false;

export default async function RetailCatalog({
  searchParams,
}: PageProps<"/workspace/retail">) {
  const [access, params] = await Promise.all([catalogAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={retailPath} />;
  const kind = params.view === "categories" ? "categories" : "products";
  const { status, page, search, filters } = readCatalogFilters(params);
  const result = await readCatalog<
    CatalogPage<ProductCategory | RetailProduct> & { currency?: string }
  >(`${retailEndpoints[kind]}?${filters}`, access.request);
  const error = retailError(params.error);

  return (
    <WorkspaceShell section="retail" {...access.session}>
      <div className="workspace-heading catalog-heading">
        <h1>Retail catalog</h1>
        {access.canManage && (
          <Link
            href={`${retailPath}/${kind}/new`}
            className="workspace-primary"
          >
            {kind === "categories" ? "Add category" : "Add product"}
          </Link>
        )}
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      <nav className="catalog-tabs" aria-label="Retail views">
        <Link
          href={retailListPath("products")}
          aria-current={kind === "products" ? "page" : undefined}
        >
          Products
        </Link>
        <Link
          href={retailListPath("categories")}
          aria-current={kind === "categories" ? "page" : undefined}
        >
          Categories
        </Link>
      </nav>
      <section
        className="workspace-panel catalog-directory"
        aria-label={kind === "products" ? "Products" : "Product categories"}
      >
        <nav className="catalog-tabs" aria-label="Retail status">
          <Link
            href={retailListPath(kind, "active", search)}
            aria-current={status === "active" ? "page" : undefined}
          >
            Active
          </Link>
          <Link
            href={retailListPath(kind, "inactive", search)}
            aria-current={status === "inactive" ? "page" : undefined}
          >
            Inactive
          </Link>
        </nav>
        <form action={retailPath} method="get" className="catalog-search">
          {kind === "categories" && (
            <input type="hidden" name="view" value="categories" />
          )}
          {status === "inactive" && (
            <input type="hidden" name="status" value="inactive" />
          )}
          <div className="workspace-field">
            <label htmlFor="retail-search">
              {kind === "categories"
                ? "Search by category name"
                : "Search by name, SKU, or barcode"}
            </label>
            <input
              id="retail-search"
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
            <Link className="catalog-link" href={retailListPath(kind, status)}>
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
                    <Link href={`${retailPath}/${kind}/${entry.id}`}>
                      <span className="catalog-list-name">
                        <strong>{entry.name}</strong>
                        {"sku" in entry && (
                          <span className="catalog-muted">
                            {entry.categoryName
                              ? `${entry.categoryName} · `
                              : ""}
                            {entry.sku} · {entry.unit}
                          </span>
                        )}
                      </span>
                      {"sellingPrice" in entry && (
                        <span className="catalog-list-price">
                          <strong>
                            {formatCatalogPrice(
                              result.data.currency ?? "LKR",
                              entry.sellingPrice,
                            )}
                          </strong>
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
              <nav className="catalog-pagination" aria-label="Retail pages">
                {page > 1 && (
                  <Link
                    className="catalog-link"
                    href={retailListPath(kind, status, search, page - 1)}
                  >
                    Previous
                  </Link>
                )}
                <span className="catalog-muted">Page {result.data.page}</span>
                {result.data.hasNext && (
                  <Link
                    className="catalog-link"
                    href={retailListPath(kind, status, search, page + 1)}
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <p role="alert">
            The retail catalog is temporarily unavailable. Try again.
          </p>
        )}
      </section>
    </WorkspaceShell>
  );
}
