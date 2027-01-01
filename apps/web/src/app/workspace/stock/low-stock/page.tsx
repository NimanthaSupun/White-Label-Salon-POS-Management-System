import type { Metadata } from "next";
import Link from "next/link";
import {
  inventoryAccess,
  readInventory,
} from "@/features/inventory/inventory-access";
import {
  inventoryPage,
  inventorySearch,
  lowStockPath,
  lowStockUrl,
  stockUrl,
  type LowStockPage,
} from "@/features/inventory/inventory";
import { ProductSearch } from "@/features/inventory/receipt-forms";
import { StockViews } from "@/features/inventory/stock-views";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Low stock | Salon POS" };
export const instant = false;

export default async function LowStock({
  searchParams,
}: PageProps<"/workspace/stock/low-stock">) {
  const [access, query] = await Promise.all([inventoryAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={lowStockPath} />;
  const q = inventorySearch(query.q);
  const page = inventoryPage(query.page);
  const filters = new URLSearchParams({ page: String(page), q });
  const result = await readInventory<LowStockPage>(
    `stock/low-stock?${filters}`,
    access.request,
  );
  const data = result.status === "ready" ? result.data : null;

  return (
    <WorkspaceShell section="low-stock" {...access.session}>
      <div className="workspace-heading">
        <h1>Low stock</h1>
        <p>
          Active products appear when retail stock reaches or falls below their
          reorder level. Expired batches are excluded.
        </p>
      </div>
      <StockViews
        owner={access.session.capabilities.includes("inventory:valuation")}
        current="low-stock"
      />
      <section
        className="workspace-panel inventory-panel workspace-editor"
        aria-label="Low-stock products"
      >
        <div>
          <ProductSearch path={lowStockPath} q={q} />
          {q && (
            <Link className="catalog-link" href={lowStockPath}>
              Clear search
            </Link>
          )}
        </div>
        {data ? (
          <>
            {data.items.length ? (
              <ul className="inventory-lines">
                {data.items.map((product) => (
                  <li key={product.id} className="inventory-line">
                    <div>
                      <strong>{product.name}</strong>
                      <p className="catalog-muted">{product.sku}</p>
                      <span
                        className="stock-level-status"
                        data-status={product.status}
                      >
                        {product.status === "OUT_OF_STOCK"
                          ? "Out of stock"
                          : "Low stock"}
                      </span>
                    </div>
                    <dl>
                      <div>
                        <dt className="catalog-muted">On hand</dt>
                        <dd>
                          {product.onHand} {product.unit}
                        </dd>
                      </div>
                      <div>
                        <dt className="catalog-muted">Reorder level</dt>
                        <dd>
                          {product.reorderLevel} {product.unit}
                        </dd>
                      </div>
                    </dl>
                    <Link
                      className="catalog-link"
                      href={stockUrl({ productId: product.id })}
                      aria-label={`View stock history for ${product.name}`}
                    >
                      View history
                    </Link>
                    {access.session.capabilities.includes(
                      "inventory:valuation",
                    ) && (
                      <Link
                        className="catalog-link"
                        href={`/workspace/stock/valuation?productId=${product.id}`}
                      >
                        Count or adjust
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {page > 1
                  ? "No products on this page."
                  : q
                    ? "No low-stock products match your search."
                    : "No active products are at or below their reorder level."}
              </p>
            )}
            {(page > 1 || data.hasNext) && (
              <nav className="catalog-pagination" aria-label="Low-stock pages">
                {page > 1 && (
                  <Link
                    className="catalog-link"
                    href={lowStockUrl(q, page - 1)}
                  >
                    Previous
                  </Link>
                )}
                <span>Page {page}</span>
                {data.hasNext && (
                  <Link
                    className="catalog-link"
                    href={lowStockUrl(q, page + 1)}
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <p role="alert">Low-stock products are temporarily unavailable.</p>
        )}
      </section>
    </WorkspaceShell>
  );
}
