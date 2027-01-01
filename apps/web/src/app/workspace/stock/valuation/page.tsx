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
export const metadata = { title: "Stock valuation and transfers | Salon POS" };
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
  internal: {
    revision: string;
    unit: string | null;
    factor: string | null;
    quantity: string;
    value: string | null;
  };
};
type Summary = {
  enabled: boolean;
  knownValue: string;
  internalValue: string;
  unknown: number;
  items: Product[];
  hasNext: boolean;
  location: string;
};
type Detail = Product & {
  location: string;
  options: { unit: string; factor: string | null }[];
  transfers: {
    id: string;
    createdAt: string;
    direction: string;
    quantity: string;
    converted: string;
    internalUnit: string;
    reason: string;
    actor: { email: string };
  }[];
  changes: {
    unit: string;
    location: { name: string };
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
        <dt>Retail on hand</dt>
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
      <div>
        <dt>Back bar</dt>
        <dd>
          {item.internal.unit
            ? item.internal.quantity + " " + item.internal.unit
            : "No transfers"}
        </dd>
      </div>
      <div>
        <dt>Back-bar value</dt>
        <dd>{amount(item.internal.value)}</dd>
      </div>
    </dl>
  );
}
function Transfers({ item }: { item: Detail }) {
  const { unit, factor } = item.internal;
  const options = unit ? [{ unit, factor }] : item.options;
  return (
    <>
      <h2>Back-bar transfers</h2>
      {unit ? (
        <p>
          1 {item.unit} = {factor} {unit}. Only return stock that can be sold
          again.
        </p>
      ) : (
        <p>
          Choose the physical unit before the first transfer. The first posting
          fixes the conversion for this product. Use a separate SKU for a
          different pack size.
        </p>
      )}
      {item.active &&
        item.value !== null &&
        item.internal.value !== null &&
        options.map((option) => (
          <details key={option.unit} className="valuation-record">
            <summary>Transfer stock · {option.unit}</summary>
            <form
              className="workspace-editor"
              action={postStock.bind(
                null,
                item.id,
                item.revision,
                randomUUID(),
                "transfers",
              )}
            >
              <input type="hidden" name="internalUnit" value={option.unit} />
              <label className="workspace-field">
                Direction
                <select name="direction" required defaultValue="">
                  <option value="">Select direction</option>
                  <option
                    value="TO_INTERNAL"
                    disabled={item.quantity === "0.000"}
                  >
                    Retail to back bar
                  </option>
                  <option
                    value="TO_RETAIL"
                    disabled={item.internal.quantity === "0.000"}
                  >
                    Back bar to retail
                  </option>
                </select>
              </label>
              <label className="workspace-field">
                {option.unit} per {item.unit}
                <input
                  name="factor"
                  type="number"
                  min="0.001"
                  step="0.001"
                  required
                  readOnly={option.factor !== null}
                  defaultValue={option.factor ?? ""}
                />
              </label>
              <label className="workspace-field">
                Quantity in retail units ({item.unit})
                <input
                  name="quantity"
                  required
                  type="number"
                  min="0.001"
                  step="0.001"
                />
              </label>
              <label className="workspace-field">
                Reason
                <input name="reason" required minLength={3} maxLength={250} />
              </label>
              <label>
                <input name="confirmed" type="checkbox" required /> I checked
                both units and the physical stock moved.
              </label>
              <button className="workspace-primary">Post transfer</button>
            </form>
          </details>
        ))}
      {item.transfers.length > 0 && (
        <details className="valuation-record">
          <summary>Latest 20 transfers</summary>
          {item.transfers.map((t) => (
            <article key={t.id} className="valuation-record">
              <strong>
                {t.direction === "TO_INTERNAL" ? "To back bar" : "To retail"} ·{" "}
                {t.quantity} {item.unit} = {t.converted} {t.internalUnit}
              </strong>
              <p>
                {time.format(new Date(t.createdAt))} · {t.actor.email} ·{" "}
                {t.reason}
              </p>
            </article>
          ))}
        </details>
      )}
    </>
  );
}
function Form({
  item,
  operation,
}: {
  item: Product;
  operation:
    | "internal-adjustments"
    | "internal-counts"
    | "counts"
    | "adjustments"
    | "opening-valuations";
}) {
  const opening = operation === "opening-valuations",
    back = operation.startsWith("internal-"),
    count = operation === "internal-counts" || operation === "counts";
  return (
    <details className="valuation-record">
      <summary>
        {opening
          ? "Record opening value"
          : count
            ? back
              ? "Back-bar physical count"
              : "Physical stock count"
            : back
              ? "Back-bar damage or spoilage"
              : "Adjust stock"}
      </summary>
      <form
        className="workspace-editor"
        action={postStock.bind(
          null,
          item.id,
          back ? item.internal.revision : item.revision,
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
                {back
                  ? "Include expired stock. Losses remove earliest expiry first. Gains have unknown expiry."
                  : "Enter the actual quantity on the shelf."}{" "}
                The difference from{" "}
                {back ? item.internal.quantity : item.quantity} will be posted
                automatically.
              </p>
            ) : (
              <label className="workspace-field">
                Adjustment type
                <select name="kind" required defaultValue="">
                  <option value="">Select a type</option>
                  {!back && <option value="GAIN">Gain · add stock</option>}
                  {!back && <option value="LOSS">Loss · remove stock</option>}
                  <option value="SPOILAGE">Spoilage · remove stock</option>
                  {!back && <option value="WASTE">Waste · remove stock</option>}
                  <option value="DAMAGE">Damage · remove stock</option>
                </select>
              </label>
            )}
            <label className="workspace-field">
              {count
                ? "Counted quantity"
                : back
                  ? "Quantity to remove"
                  : "Quantity to add or remove"}{" "}
              ({back ? item.internal.unit : item.unit})
              <input
                name="quantity"
                required
                type="number"
                min={count ? "0" : "0.001"}
                step="0.001"
                max="99999999999.999"
              />
            </label>
            {back && !count ? (
              <p>
                Removes earliest expiry first. Record ordinary back-bar waste
                under Service recipes.
              </p>
            ) : (
              <>
                <label className="workspace-field">
                  Unit cost for additional stock (LKR per{" "}
                  {back ? item.internal.unit : item.unit})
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
            {item.internal.unit && (
              <>
                <Form item={item} operation="internal-counts" />
                <Form item={item} operation="internal-adjustments" />
              </>
            )}
            <Form item={item} operation="adjustments" />
          </>
        ) : (
          <p>Archived product · read only</p>
        )}
        <Transfers item={item} />
        <h2>Latest counts and adjustments</h2>
        {!item.changes.length && <p>No changes recorded.</p>}
        {item.changes.map((c) => (
          <article key={c.id} className="valuation-record">
            <strong>
              {c.location.name} · {c.kind} · {c.expected} → {c.counted} {c.unit}
            </strong>
            {c.kind === "COUNT" && (
              <p>
                Count variance {c.variance} {c.unit}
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
        <h1>Stock valuation and transfers</h1>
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
              {query.transfer === "1"
                ? query.error === "fields"
                  ? "Check quantity, reason and conversion. Both quantities must be exact to three decimal places."
                  : query.error === "changed"
                    ? "Check current stock, locked units and available quantity."
                    : "Check transfer history before retrying."
                : query.error === "changed"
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
              <h2>Retail value · {amount(summary.knownValue)}</h2>
              <h2>Back-bar value · {amount(summary.internalValue)}</h2>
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
                    {item.active ? "Count, adjust or transfer" : "View history"}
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
