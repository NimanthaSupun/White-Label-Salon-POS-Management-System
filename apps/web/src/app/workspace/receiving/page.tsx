import { EmptyState } from "@/features/workspace/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import {
  formatCatalogPrice,
  type CatalogPage,
} from "@/features/catalog/catalog";
import {
  inventoryAccess,
  readInventory,
} from "@/features/inventory/inventory-access";
import {
  inventoryPage,
  receiptError,
  receivingPath,
  stockPath,
  type ReceiptStatus,
  type ReceiptSummary,
} from "@/features/inventory/inventory";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Stock receiving | Salon POS" };
export const instant = false;

function listUrl(status: ReceiptStatus, page = 1) {
  const query = new URLSearchParams();
  if (status === "POSTED") query.set("status", "posted");
  if (page > 1) query.set("page", String(page));
  return query.size ? `${receivingPath}?${query}` : receivingPath;
}

export default async function Receiving({
  searchParams,
}: PageProps<"/workspace/receiving">) {
  const [access, query] = await Promise.all([inventoryAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={receivingPath} />;
  const status = query.status === "posted" ? "POSTED" : "DRAFT";
  const page = inventoryPage(query.page);
  const result = await readInventory<
    CatalogPage<ReceiptSummary> & { currency: string }
  >(
    `goods-receipts?${new URLSearchParams({ status, page: String(page) })}`,
    access.request,
  );
  const error = receiptError(query.error);

  return (
    <WorkspaceShell section="receiving" {...access.session}>
      <div className="workspace-heading catalog-heading">
        <div>
          <h1>Stock receiving</h1>
          <Link className="catalog-link" href={stockPath}>
            Stock movement history
          </Link>
        </div>
        {access.canReceive && (
          <Link className="workspace-primary" href={`${receivingPath}/new`}>
            New goods receipt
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
        aria-label="Goods receipts"
      >
        <nav className="catalog-tabs" aria-label="Goods receipt status">
          <Link
            href={listUrl("DRAFT")}
            aria-current={status === "DRAFT" ? "page" : undefined}
          >
            Drafts
          </Link>
          <Link
            href={listUrl("POSTED")}
            aria-current={status === "POSTED" ? "page" : undefined}
          >
            Posted
          </Link>
        </nav>
        {result.status === "ready" ? (
          <>
            {result.data.items.length > 0 ? (
              <ul className="catalog-list">
                {result.data.items.map((row) => (
                  <li key={row.id}>
                    <Link href={`${receivingPath}/${row.id}`}>
                      <span className="catalog-list-name">
                        <strong>{row.receiptNumber ?? row.supplierName}</strong>
                        <span className="catalog-muted">
                          {row.receiptNumber ? `${row.supplierName} · ` : ""}
                          {row.receivedOn}
                          {row.supplierReference
                            ? ` · ${row.supplierReference}`
                            : ""}
                        </span>
                      </span>
                      {row.totalCost && (
                        <span className="catalog-list-price">
                          {formatCatalogPrice(
                            result.data.currency,
                            row.totalCost,
                          )}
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
              <EmptyState kind="receiving">
                {page > 1
                  ? "No receipts on this page."
                  : status === "POSTED"
                    ? "No posted goods receipts yet."
                    : "No draft goods receipts yet."}
              </EmptyState>
            )}
            {(page > 1 || result.data.hasNext) && (
              <nav
                className="catalog-pagination"
                aria-label="Goods receipt pages"
              >
                {page > 1 && (
                  <Link
                    className="catalog-link"
                    href={listUrl(status, page - 1)}
                  >
                    Previous
                  </Link>
                )}
                <span>Page {page}</span>
                {result.data.hasNext && (
                  <Link
                    className="catalog-link"
                    href={listUrl(status, page + 1)}
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <p role="alert">Goods receipts are temporarily unavailable.</p>
        )}
      </section>
    </WorkspaceShell>
  );
}
