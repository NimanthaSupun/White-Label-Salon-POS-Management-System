import { EmptyState } from "@/features/workspace/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import { checkoutPath } from "@/features/checkout/checkout";
import {
  activeProducts,
  inventoryAccess,
  readInventory,
} from "@/features/inventory/inventory-access";
import {
  inventoryIdPattern,
  inventoryPage,
  inventorySearch,
  receivingPath,
  stockPath,
  stockUrl,
  type MovementPage,
} from "@/features/inventory/inventory";
import {
  ProductChoice,
  ProductSearch,
} from "@/features/inventory/receipt-forms";
import { StockViews } from "@/features/inventory/stock-views";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = {
  title: "Stock movement history | Salon POS",
};
export const instant = false;

const salonTime = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

export default async function Stock({
  searchParams,
}: PageProps<"/workspace/stock">) {
  const [access, query] = await Promise.all([inventoryAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={stockPath} />;
  const productId =
    typeof query.productId === "string" &&
    inventoryIdPattern.test(query.productId)
      ? query.productId
      : undefined;
  const q = inventorySearch(query.q);
  const page = inventoryPage(query.page);
  const filters = new URLSearchParams({
    page: String(page),
    ...(productId && { productId }),
  });
  const [result, products] = await Promise.all([
    readInventory<MovementPage>(`stock/movements?${filters}`, access.request),
    activeProducts(access.request, q),
  ]);
  const data = result.status === "ready" ? result.data : null;
  return (
    <WorkspaceShell section="stock" {...access.session}>
      <Link className="catalog-link" href={receivingPath}>
        ← Stock receiving
      </Link>
      <div className="workspace-heading">
        <h1>Stock movement history</h1>
      </div>
      <StockViews
        owner={access.session.capabilities.includes("inventory:valuation")}
        current="movements"
      />
      <div className="inventory-profile">
        <section
          className="workspace-panel catalog-editor workspace-editor"
          aria-label="Find product stock"
        >
          <ProductSearch path={stockPath} q={q} />
          {products.status === "ready" && products.data.items.length > 0 && (
            <form className="catalog-search" method="get" action={stockPath}>
              {q && <input type="hidden" name="q" value={q} />}
              <ProductChoice
                products={products.data.items}
                productId={productId}
              />
              <button type="submit" className="workspace-primary">
                View product stock
              </button>
            </form>
          )}
          {products.status === "ready" && products.data.hasNext && (
            <p className="catalog-muted">
              Refine the search to see more specific matches.
            </p>
          )}
          {(productId || q) && (
            <Link className="catalog-link" href={stockPath}>
              Clear filters
            </Link>
          )}
        </section>
        {data?.product && (
          <section
            className="workspace-panel inventory-panel"
            aria-label="Stock on hand"
          >
            <h2>
              {data.product.name} · {data.product.sku}
            </h2>
            <p>
              {access.session.capabilities.includes("inventory:valuation") && (
                <Link
                  className="catalog-link"
                  href={`/workspace/stock/valuation?productId=${data.product.id}`}
                >
                  Count or adjust stock
                </Link>
              )}{" "}
              On hand:{" "}
              <strong>
                {data.onHand} {data.product.unit}
              </strong>
            </p>
          </section>
        )}
        <section
          className="workspace-panel workspace-editor inventory-panel"
          aria-label="Stock movements"
        >
          {data ? (
            <>
              {data.items.length > 0 ? (
                <ul className="inventory-lines">
                  {data.items.map((movement) => (
                    <li key={movement.id} className="inventory-line">
                      <div>
                        <strong>{movement.productName}</strong>
                        <p className="catalog-muted">
                          {movement.sku} · {movement.location}
                        </p>
                      </div>
                      <div>
                        <strong>
                          {movement.kind === "TRANSFER" &&
                            (movement.quantity.startsWith("-")
                              ? "To back bar · "
                              : "From back bar · ")}
                          {movement.kind === "SUPPLIER_RETURN" &&
                            "Supplier return · "}
                          {movement.kind === "RETURN" && "Returned · "}
                          {[
                            "GAIN",
                            "LOSS",
                            "DAMAGE",
                            "SPOILAGE",
                            "WASTE",
                            "COUNT",
                          ].includes(movement.kind) && movement.kind + " · "}
                          {movement.quantity.startsWith("-") ? "" : "+"}
                          {movement.quantity} {movement.unit}
                        </strong>
                        <p className="catalog-muted">
                          {salonTime.format(new Date(movement.occurredAt))}
                          {movement.lots.map((lot, i) => (
                            <span
                              style={{
                                display: "block",
                                overflowWrap: "anywhere",
                              }}
                              key={i}
                            >
                              Batch {lot.lotNumber ?? "unknown"} · Expiry{" "}
                              {lot.expiresOn ?? "unknown"} · {lot.quantity}{" "}
                              {movement.unit}
                            </span>
                          ))}
                        </p>
                      </div>
                      {movement.receiptId && (
                        <Link
                          className="catalog-link"
                          href={`${receivingPath}/${movement.receiptId}`}
                        >
                          {movement.receiptNumber}
                        </Link>
                      )}
                      {movement.saleId &&
                        (access.session.capabilities.includes(
                          "checkout:draft",
                        ) ? (
                          <Link
                            className="catalog-link"
                            href={`${checkoutPath}/${movement.saleId}`}
                          >
                            {movement.saleReceiptNumber}
                          </Link>
                        ) : (
                          <span>{movement.saleReceiptNumber}</span>
                        ))}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState kind="stock">
                  {page > 1
                    ? "No stock movements on this page."
                    : "No stock movements yet."}
                </EmptyState>
              )}
              {(page > 1 || data.hasNext) && (
                <nav
                  className="catalog-pagination"
                  aria-label="Stock movement pages"
                >
                  {page > 1 && (
                    <Link
                      className="catalog-link"
                      href={stockUrl({ productId, q, page: page - 1 })}
                    >
                      Previous
                    </Link>
                  )}
                  <span>Page {page}</span>
                  {data.hasNext && (
                    <Link
                      className="catalog-link"
                      href={stockUrl({ productId, q, page: page + 1 })}
                    >
                      Next
                    </Link>
                  )}
                </nav>
              )}
            </>
          ) : (
            <p role="alert">
              {result.status === "missing"
                ? "Product not found."
                : "Stock movements are temporarily unavailable."}
            </p>
          )}
        </section>
      </div>
    </WorkspaceShell>
  );
}
