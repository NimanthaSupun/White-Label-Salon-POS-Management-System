import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import {
  activeProducts,
  inventoryAccess,
  readInventory,
} from "@/features/inventory/inventory-access";
import {
  inventoryIdPattern,
  inventorySearch,
  receiptDraftCookie,
  receiptError,
  receivingPath,
  stockUrl,
  type Receipt,
  type ReceiptDraft,
  type ReceiptOptions,
} from "@/features/inventory/inventory";
import { changeReceipt } from "@/features/inventory/receipt-actions";
import {
  ProductSearch,
  ReceiptHeaderForm,
  ReceiptLineForm,
} from "@/features/inventory/receipt-forms";
import { readWorkspaceState } from "@/features/workspace/browser-state";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Goods receipt | Salon POS" };
export const instant = false;

const notices: Readonly<Record<string, string>> = {
  draft: "Draft created.",
  updated: "Receipt details saved.",
  line: "Line added.",
  removed: "Line removed.",
  posted: "Goods receipt posted and stock updated.",
};

const salonTime = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

export default async function ReceiptDetails({
  params,
  searchParams,
}: PageProps<"/workspace/receiving/[id]">) {
  const [access, { id }, query] = await Promise.all([
    inventoryAccess(),
    params,
    searchParams,
  ]);
  const isNew = id === "new";
  if (!isNew && !inventoryIdPattern.test(id)) notFound();
  const path = `${receivingPath}/${id}` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (isNew && !access.canReceive) redirect(`${receivingPath}?error=access`);
  const result = isNew
    ? null
    : await readInventory<Receipt>(`goods-receipts/${id}`, access.request);
  if (result?.status === "missing") notFound();
  const receipt = result?.status === "ready" ? result.data : undefined;
  const draftEditable = receipt?.status === "DRAFT" && access.canReceive;
  const q = inventorySearch(query.q);
  const [options, products, draftState] = await Promise.all([
    isNew || draftEditable
      ? readInventory<ReceiptOptions>(
          "goods-receipts/supplier-options",
          access.request,
        )
      : null,
    draftEditable ? activeProducts(access.request, q) : null,
    query.error && (isNew || draftEditable)
      ? readWorkspaceState<ReceiptDraft>(
          receiptDraftCookie,
          access.session.csrfToken,
        )
      : null,
  ]);
  const draft =
    draftState?.path === path &&
    draftState.revision === (receipt?.revision ?? null)
      ? draftState
      : null;
  const error = receiptError(
    draftState?.path === path && !draft ? "receipt_stale" : query.error,
  );
  const notice =
    typeof query.saved === "string" && Object.hasOwn(notices, query.saved)
      ? notices[query.saved]
      : undefined;
  const catalog = products?.status === "ready" ? products.data : null;
  const savingOptions = options?.status === "ready" ? options.data : null;

  return (
    <WorkspaceShell section="receiving" {...access.session}>
      <Link
        href={
          receipt?.status === "POSTED"
            ? `${receivingPath}?status=posted`
            : receivingPath
        }
        className="catalog-link catalog-back"
      >
        ← Stock receiving
      </Link>
      <div className="workspace-heading catalog-heading">
        <h1>
          {isNew
            ? "New goods receipt"
            : (receipt?.receiptNumber ?? "Draft goods receipt")}
        </h1>
      </div>
      {notice && (
        <p className="workspace-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      <div className="inventory-profile">
        {result?.status === "unavailable" && (
          <p className="workspace-panel" role="alert">
            The goods receipt is temporarily unavailable.
          </p>
        )}
        {(isNew || draftEditable) &&
          (savingOptions ? (
            <ReceiptHeaderForm
              key={`${receipt?.revision ?? "new"}-${query.error}`}
              receipt={receipt}
              options={savingOptions}
              values={draft?.form === "header" ? draft.values : undefined}
              requestId={isNew ? randomUUID() : undefined}
            />
          ) : (
            <p className="workspace-panel" role="alert">
              Supplier options are temporarily unavailable.
            </p>
          ))}
        {isNew && savingOptions?.suppliers.length === 0 && (
          <Link className="catalog-link" href="/workspace/suppliers">
            View supplier directory
          </Link>
        )}
        {receipt?.status === "POSTED" && (
          <dl className="workspace-panel inventory-panel inventory-summary catalog-fields catalog-details">
            <div>
              <dt>Supplier</dt>
              <dd>{receipt.supplierName}</dd>
            </div>
            {receipt.supplierReference && (
              <div>
                <dt>Supplier reference</dt>
                <dd>{receipt.supplierReference}</dd>
              </div>
            )}
            <div>
              <dt>Received date</dt>
              <dd>{receipt.receivedOn}</dd>
            </div>
            {receipt.postedAt && (
              <div>
                <dt>Posted</dt>
                <dd>{salonTime.format(new Date(receipt.postedAt))}</dd>
              </div>
            )}
            <div>
              <dt>Total receiving cost</dt>
              <dd>
                {formatCatalogPrice(
                  receipt.currency,
                  receipt.totalCost ?? "0.00",
                )}
              </dd>
            </div>
          </dl>
        )}
        {receipt && (
          <section
            className="workspace-panel workspace-editor inventory-panel"
            aria-labelledby="receipt-products"
          >
            <h2 id="receipt-products">Receipt lines</h2>
            {receipt.lines.length ? (
              <ul className="inventory-lines">
                {receipt.lines.map((line) => (
                  <li key={line.id} className="inventory-line">
                    <div>
                      <strong>{line.productName}</strong>
                      <p className="catalog-muted">
                        {line.sku} · {line.quantity} {line.unit}
                        <br />
                        Batch {line.lotNumber ?? "unknown"} · Expiry{" "}
                        {line.expiresOn ?? "unknown"}
                      </p>
                      {receipt.status === "POSTED" && (
                        <Link
                          className="catalog-link"
                          href={stockUrl({ productId: line.productId })}
                        >
                          View stock
                        </Link>
                      )}
                    </div>
                    <dl>
                      <div>
                        <dt className="catalog-muted">Unit cost</dt>
                        <dd>
                          {formatCatalogPrice(receipt.currency, line.unitCost)}
                        </dd>
                      </div>
                      <div>
                        <dt className="catalog-muted">Line cost</dt>
                        <dd>
                          {formatCatalogPrice(receipt.currency, line.lineTotal)}
                        </dd>
                      </div>
                      {receipt.status === "POSTED" && (
                        <div>
                          <dt className="catalog-muted">
                            Retail price at posting
                          </dt>
                          <dd>
                            {formatCatalogPrice(
                              receipt.currency,
                              line.sellingPrice,
                            )}
                          </dd>
                        </div>
                      )}
                    </dl>
                    {draftEditable && (
                      <form
                        action={changeReceipt.bind(
                          null,
                          receipt.id,
                          receipt.revision,
                          line.id,
                        )}
                      >
                        <button
                          className="workspace-sign-out"
                          type="submit"
                          aria-label={`Remove ${line.productName} line`}
                        >
                          Remove
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Add a product to start this receipt.</p>
            )}
            {receipt.lines.length > 0 && receipt.draftTotal && (
              <p>
                Draft total{" "}
                <strong>
                  {formatCatalogPrice(receipt.currency, receipt.draftTotal)}
                </strong>
              </p>
            )}
          </section>
        )}
        {draftEditable && receipt && (
          <>
            <section
              className="workspace-panel workspace-editor inventory-panel catalog-editor"
              aria-labelledby="add-receipt-line"
            >
              <h2 id="add-receipt-line">Add a product</h2>
              <ProductSearch path={path} q={q} />
              {catalog?.hasNext && (
                <p className="catalog-muted">
                  Refine the search to see more specific matches.
                </p>
              )}
              {catalog?.items.length ? (
                <ReceiptLineForm
                  key={`${receipt.revision}-${q}-${query.error}`}
                  receipt={receipt}
                  products={catalog.items}
                  requestId={randomUUID()}
                  q={q}
                  values={draft?.form === "line" ? draft.values : undefined}
                />
              ) : (
                <p>
                  {catalog
                    ? "No active products match this search."
                    : "Products are temporarily unavailable."}
                </p>
              )}
            </section>
            {receipt.lines.length > 0 && (
              <details className="workspace-panel inventory-panel inventory-confirm">
                <summary>Post goods receipt</summary>
                <form
                  action={changeReceipt.bind(
                    null,
                    receipt.id,
                    receipt.revision,
                    undefined,
                  )}
                >
                  <p>
                    Posting adds these quantities to retail stock and finalizes
                    the receipt.
                  </p>
                  <button className="workspace-primary" type="submit">
                    Confirm and post
                  </button>
                </form>
              </details>
            )}
          </>
        )}
      </div>
    </WorkspaceShell>
  );
}
