import { EmptyState } from "@/features/workspace/empty-state";
import Link from "next/link";
import {
  inventoryAccess,
  readInventory,
} from "@/features/inventory/inventory-access";
import {
  inventoryPage,
  inventorySearch,
  stockUrl,
  receivingPath,
} from "@/features/inventory/inventory";
import { StockViews } from "@/features/inventory/stock-views";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata = { title: "Batches & expiry | Salon POS" };
export const instant = false;
const path = "/workspace/stock/batches";
const labels = {
  EXPIRED: "Expired",
  SOON: "Expires within 30 days",
  UNKNOWN: "Unknown expiry",
  OK: "More than 30 days",
};
type Batch = {
  lotId: string;
  productId: string;
  sku: string;
  name: string;
  location: string;
  quantity: string;
  unit: string;
  lotNumber: string | null;
  expiresOn: string | null;
  receiptId: string | null;
  receiptNumber: string | null;
  status: keyof typeof labels;
};

export default async function Batches({
  searchParams,
}: PageProps<"/workspace/stock/batches">) {
  const [access, query] = await Promise.all([inventoryAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={path} />;
  const q = inventorySearch(query.q),
    page = inventoryPage(query.page);
  const filter =
    typeof query.filter === "string" &&
    ["SOON", "EXPIRED", "UNKNOWN"].includes(query.filter)
      ? query.filter
      : "ALL";
  const params = (n: number) =>
    new URLSearchParams({ q, page: String(n), filter });
  const result = await readInventory<{ items: Batch[]; hasNext: boolean }>(
    `stock/batches?${params(page)}`,
    access.request,
  );
  const data = result.status === "ready" ? result.data : null;
  return (
    <WorkspaceShell section="stock" {...access.session}>
      <div className="workspace-heading">
        <h1>Batches &amp; expiry</h1>
        <p>
          Check each location before picking. Use the earliest expiry first and
          undated stock last. Expired stock cannot be sold or transferred.
        </p>
      </div>
      <StockViews
        current="batches"
        owner={access.session.capabilities.includes("inventory:valuation")}
      />
      <section
        className="workspace-panel inventory-panel workspace-editor"
        aria-label="Batch balances"
      >
        <form action={path} className="batch-filters">
          <div className="workspace-field">
            <label htmlFor="batch-search">Product, SKU or batch</label>
            <input id="batch-search" name="q" defaultValue={q} maxLength={80} />
          </div>
          <div className="workspace-field">
            <label htmlFor="expiry-filter">Expiry</label>
            <select id="expiry-filter" name="filter" defaultValue={filter}>
              <option value="ALL">All batches</option>
              {["EXPIRED", "SOON", "UNKNOWN"].map((k) => (
                <option key={k} value={k}>
                  {labels[k as keyof typeof labels]}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="primary-button">
            Apply filters
          </button>
        </form>
        {!data ? (
          <p role="alert">Batch balances are unavailable.</p>
        ) : (
          <>
            {!data.items.length && (
              <EmptyState kind="stock">No batches found.</EmptyState>
            )}
            {data.items.map((b) => (
              <article
                key={b.lotId + b.location}
                style={{
                  overflowWrap: "anywhere",
                  borderTop: "1px solid currentColor",
                  paddingBlock: "1rem",
                }}
              >
                <strong
                  style={{
                    color: b.status === "EXPIRED" ? "#ad2424" : undefined,
                  }}
                >
                  {labels[b.status]} {b.expiresOn && " · " + b.expiresOn}
                </strong>
                <h2>
                  <Link
                    className="catalog-link"
                    href={stockUrl({ productId: b.productId })}
                  >
                    {b.name} · {b.sku}
                  </Link>
                </h2>
                <p>
                  Batch {b.lotNumber ?? "unknown"} · {b.location} · {b.quantity}{" "}
                  {b.unit}
                </p>
                {b.receiptId && (
                  <Link
                    className="catalog-link"
                    href={`${receivingPath}/${b.receiptId}`}
                  >
                    {b.receiptNumber}
                  </Link>
                )}
              </article>
            ))}
            <nav aria-label="Batch pages">
              {page > 1 && (
                <Link href={path + "?" + params(page - 1)}>Previous</Link>
              )}{" "}
              Page {page}{" "}
              {data.hasNext && (
                <Link href={path + "?" + params(page + 1)}>Next</Link>
              )}
            </nav>
          </>
        )}
      </section>
    </WorkspaceShell>
  );
}
