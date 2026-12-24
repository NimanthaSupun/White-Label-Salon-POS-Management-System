import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  inventoryAccess,
  readInventory,
} from "@/features/inventory/inventory-access";
import {
  inventoryIdPattern,
  inventorySearch,
  inventoryPage,
  receivingPath,
  stockPath,
  stockUrl,
} from "@/features/inventory/inventory";
import { StockViews } from "@/features/inventory/stock-views";
import { postStock } from "@/features/inventory/valuation-actions";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";
import "./valuation.css";

const path = "/workspace/stock/valuation";
export const instant = false;
export const metadata = { title: "Retail valuation and counts | Salon POS" };
type Product = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  active: boolean;
  quantity: string;
  value: string | null;
  average: string | null;
  revision: string;
};
type Summary = {
  enabled: boolean;
  knownValue: string;
  unknown: number;
  items: Product[];
  hasNext: boolean;
  location: string;
};
type Detail = Product & {
  location: string;
  changes: {
    id: string;
    kind: string;
    createdAt: string;
    actor: { email: string };
    expected: string;
    counted: string;
    variance: string;
    reason: string;
    unitCost: string | null;
    openingValue: string | null;
    evidence: string | null;
  }[];
  movements: {
    id: string;
    kind: string;
    quantityDelta: string;
    occurredAt: string;
    cost: { delta: string | null; balanceAfter: string | null; method: string };
    change: { kind: string } | null;
    saleLine: { saleId: string } | null;
    returned: { reversalId: string; line: { saleId: string } } | null;
    line: { receiptId: string } | null;
  }[];
};
const time = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});
function amount(value: string | null) {
  if (value === null) return "Unvalued";
  const [whole, part = ""] = value.split(".");
  return (
    "LKR " +
    whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
    "." +
    part.replace(/0+$/, "").padEnd(2, "0")
  );
}
function Figures({ item }: { item: Product }) {
  return (
    <dl className="valuation-figures">
      <div>
        <dt>On hand</dt>
        <dd>
          {item.quantity} {item.unit}
        </dd>
      </div>
      <div>
        <dt>Average cost</dt>
        <dd>{item.quantity === "0.000" ? "—" : amount(item.average)}</dd>
      </div>
      <div>
        <dt>Stock value</dt>
        <dd>{amount(item.value)}</dd>
      </div>
    </dl>
  );
}
function Form({
  item,
  operation,
}: {
  item: Product;
  operation: "counts" | "adjustments" | "opening-valuations";
}) {
  const opening = operation === "opening-valuations",
    count = operation === "counts";
  return (
    <details className="valuation-record">
      <summary>
        {opening
          ? "Record opening value"
          : count
            ? "Physical stock count"
            : "Adjust stock"}
      </summary>
      <form
        className="workspace-editor"
        action={postStock.bind(
          null,
          item.id,
          item.revision,
          randomUUID(),
          operation,
        )}
      >
        {opening ? (
          <>
            <p>
              Document the value of all {item.quantity} {item.unit} currently
              held. This leaves historical transactions unchanged.
            </p>
            <label className="workspace-field">
              Total value (LKR)
              <input
                type="number"
                required
                step="0.000001"
                min="0"
                name="totalValue"
              />
            </label>
            <label className="workspace-field">
              Evidence or document reference
              <input required minLength={3} maxLength={250} name="evidence" />
            </label>
          </>
        ) : (
          <>
            {count ? (
              <p>
                Enter the actual quantity on the shelf. The difference from{" "}
                {item.quantity} will be posted automatically.
              </p>
            ) : (
              <label className="workspace-field">
                Adjustment type
                <select name="kind" required defaultValue="">
                  <option value="">Select a type</option>
                  <option value="GAIN">Gain · add stock</option>
                  <option value="LOSS">Loss · remove stock</option>
                  <option value="DAMAGE">Damage · remove stock</option>
                </select>
              </label>
            )}
            <label className="workspace-field">
              {count ? "Counted quantity" : "Quantity to add or remove"} (
              {item.unit})
              <input
                name="quantity"
                required
                type="number"
                min={count ? "0" : "0.001"}
                step="0.001"
                max="99999999999.999"
              />
            </label>
            <label className="workspace-field">
              Unit cost for additional stock (LKR)
              <input
                name="unitCost"
                type="number"
                step="0.01"
                min="0"
                max="999999999999.99"
              />
            </label>
            <p>Enter a documented unit cost only when stock increases.</p>
          </>
        )}
        <label className="workspace-field">
          Reason
          <input name="reason" required minLength={3} maxLength={250} />
        </label>
        <label>
          <input type="checkbox" required /> I checked this entry and understand
          posting is permanent.
        </label>
        <button type="submit" className="workspace-primary">
          {opening
            ? "Post opening value"
            : count
              ? "Post count"
              : "Post adjustment"}
        </button>
      </form>
    </details>
  );
}
function ProductDetail({ item }: { item: Detail }) {
  return (
    <div className="valuation-grid">
      <section className="workspace-panel workspace-editor">
        <Link className="catalog-link" href={path}>
          ← All products
        </Link>
        <h2>{item.name}</h2>
        <p>
          {item.sku} · {item.location}
        </p>
        <Figures item={item} />
        <Link className="catalog-link" href={stockUrl({ productId: item.id })}>
          View movement history
        </Link>
        {item.active ? (
          <>
            {item.value === null && (
              <>
                <p className="workspace-notice">
                  Some costs are missing. New receipts alone cannot establish
                  the opening value.
                </p>
                <Form item={item} operation="opening-valuations" />
              </>
            )}
            <Form item={item} operation="counts" />
            <Form item={item} operation="adjustments" />
          </>
        ) : (
          <p>Archived product · read only</p>
        )}
        <h2>Latest counts and adjustments</h2>
        {!item.changes.length && <p>No changes recorded.</p>}
        {item.changes.map((c) => (
          <article key={c.id} className="valuation-record">
            <strong>
              {c.kind} · {c.expected} → {c.counted} {item.unit}
            </strong>
            {c.kind === "COUNT" && (
              <p>
                Count variance {c.variance} {item.unit}
              </p>
            )}
            <p>{c.reason}</p>
            {c.unitCost !== null && <p>Unit cost {amount(c.unitCost)}</p>}
            {c.openingValue !== null && (
              <p>
                {amount(c.openingValue)} · {c.evidence}
              </p>
            )}
            <small>
              {time.format(new Date(c.createdAt))} · {c.actor.email}
            </small>
          </article>
        ))}
      </section>
      <section className="workspace-panel workspace-editor">
        <h2>Latest movement costs</h2>
        {!item.movements.length && <p>No movements recorded.</p>}
        {item.movements.map((m) => (
          <article key={m.id} className="valuation-record">
            <strong>
              {m.change?.kind ?? m.kind} · {m.quantityDelta} {item.unit}
            </strong>
            <p>Value change {amount(m.cost.delta)}</p>
            {m.cost.method !== "LEGACY" && (
              <p>Balance {amount(m.cost.balanceAfter)}</p>
            )}
            <small>
              {time.format(new Date(m.occurredAt))} ·{" "}
              {m.cost.method.replaceAll("_", " ")}
            </small>
            {m.saleLine && (
              <Link
                className="catalog-link"
                href={`/workspace/checkout/${m.saleLine.saleId}`}
              >
                Sale
              </Link>
            )}
            {m.returned && (
              <Link
                className="catalog-link"
                href={`/workspace/checkout/${m.returned.line.saleId}/reversals/${m.returned.reversalId}`}
              >
                Correction receipt
              </Link>
            )}
            {m.line && (
              <Link
                className="catalog-link"
                href={`${receivingPath}/${m.line.receiptId}`}
              >
                Goods receipt
              </Link>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
export default async function Valuation({
  searchParams,
}: PageProps<"/workspace/stock/valuation">) {
  const [access, query] = await Promise.all([inventoryAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.session.capabilities.includes("inventory:valuation"))
    redirect(stockPath);
  const id = query.productId;
  if (
    id !== undefined &&
    (typeof id !== "string" || !inventoryIdPattern.test(id))
  )
    notFound();
  const page = inventoryPage(query.page),
    q = inventorySearch(query.q);
  const params = (n: number) => new URLSearchParams({ q, page: String(n) });
  const result = await readInventory<Summary>(
    `stock/valuation?${params(page)}`,
    access.request,
  );
  if (result.status !== "ready") return <WorkspaceUnavailable path={path} />;
  const summary = result.data;
  const detail =
    id && summary.enabled
      ? await readInventory<Detail>(
          `stock/products/${id}/count`,
          access.request,
        )
      : null;
  if (detail?.status === "missing") notFound();
  if (detail?.status === "unavailable")
    return <WorkspaceUnavailable path={path} />;
  return (
    <WorkspaceShell section="stock" {...access.session}>
      <div className="workspace-heading">
        <h1>Retail valuation and counts</h1>
        <p>Moving weighted average · Owner only</p>
      </div>
      <StockViews current="valuation" owner />
      {!summary.enabled ? (
        <p className="workspace-notice">
          Valuation and adjustments are locked pending production review.
        </p>
      ) : (
        <>
          {query.saved === "1" && (
            <p role="status" className="workspace-notice">
              Stock entry posted. Review the updated balance below.
            </p>
          )}
          {query.error && (
            <p role="alert" className="workspace-notice workspace-error">
              {query.error === "changed"
                ? "Stock changed or the adjustment exceeds the available balance. Check the shelf again."
                : query.error === "fields"
                  ? "Check quantities, reason and cost. Supply a unit cost only for gains."
                  : "Could not confirm the entry. Check history before retrying."}
            </p>
          )}
          {detail ? (
            <ProductDetail item={detail.data} />
          ) : (
            <section className="workspace-panel workspace-editor">
              <h2>Known stock value · {amount(summary.knownValue)}</h2>
              <p>
                {summary.location} · All products including archived stock ·{" "}
                {summary.unknown} unvalued products excluded
              </p>
              <form action={path} className="workspace-field">
                <label htmlFor="stock-search">
                  Search name, SKU or barcode
                </label>
                <input
                  name="q"
                  id="stock-search"
                  defaultValue={q}
                  maxLength={80}
                />
                <button className="workspace-primary">Search</button>
              </form>
              {!summary.items.length && <p>No matching products.</p>}
              {summary.items.map((item) => (
                <article key={item.id} className="valuation-record">
                  <strong>
                    {item.name} · {item.sku}
                    {item.active ? "" : " · Archived"}
                  </strong>
                  <Figures item={item} />
                  <Link
                    className="catalog-link"
                    href={`${path}?productId=${item.id}`}
                  >
                    {item.active ? "Count or adjust" : "View history"}
                  </Link>
                </article>
              ))}
              <nav className="catalog-pagination" aria-label="Valuation pages">
                {page > 1 && (
                  <Link
                    className="catalog-link"
                    href={`${path}?${params(page - 1)}`}
                  >
                    Previous
                  </Link>
                )}
                {summary.hasNext && (
                  <Link
                    className="catalog-link"
                    href={`${path}?${params(page + 1)}`}
                  >
                    Next
                  </Link>
                )}
              </nav>
            </section>
          )}
        </>
      )}
    </WorkspaceShell>
  );
}
