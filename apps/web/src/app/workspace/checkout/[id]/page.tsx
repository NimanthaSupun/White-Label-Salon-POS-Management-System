import { abandonDraft } from "@/features/checkout/reversal-actions";
import { TaxBreakdown } from "@/features/checkout/tax-breakdown";
import {
  DiscountControls,
  Savings,
} from "@/features/checkout/discount-controls";
import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import { CartLineForm } from "@/features/checkout/cart-line-form";
import {
  checkoutAccess,
  checkoutItems,
  readCheckout,
} from "@/features/checkout/checkout-access";
import {
  chooseCustomer,
  removeCheckoutLine,
  searchCheckoutCustomers,
} from "@/features/checkout/checkout-actions";
import {
  cartPath,
  checkoutCustomerCookie,
  checkoutError,
  checkoutIdPattern,
  checkoutLineCookie,
  checkoutPath,
  type CheckoutDraft,
  type CheckoutStaff,
  type LineDraft,
} from "@/features/checkout/checkout";
import { PostedReceipt } from "@/features/checkout/posted-receipt";
import { readCustomers } from "@/features/customers/customer-access";
import type { CustomerPage } from "@/features/customers/customers";
import { inventorySearch } from "@/features/inventory/inventory";
import { readWorkspaceState } from "@/features/workspace/browser-state";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Checkout cart | Salon POS" };
export const instant = false;

export default async function CheckoutCart({
  params,
  searchParams,
}: PageProps<"/workspace/checkout/[id]">) {
  const [access, { id }, query] = await Promise.all([
    checkoutAccess(),
    params,
    searchParams,
  ]);
  if (!checkoutIdPattern.test(id)) notFound();
  const path = `${checkoutPath}/${id}` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  const result = await readCheckout<CheckoutDraft>(
    `sales/${id}`,
    access.request,
  );
  if (result.status === "missing") notFound();
  const draft = result.status === "ready" ? result.data : null;
  const historyLink =
    draft && access.session.capabilities.includes("checkout:price-history") ? (
      <Link
        className="catalog-link print:hidden"
        href={`${path}/price-history`}
      >
        Variable price history
      </Link>
    ) : null;
  if (draft?.status === "POSTED") {
    return (
      <WorkspaceShell section="checkout" {...access.session}>
        {query.error === "checkout_posted" && (
          <p role="alert" className="workspace-notice workspace-error">
            {checkoutError(query.error)}
          </p>
        )}
        {historyLink}
        {access.session.capabilities.includes("checkout:reverse") && (
          <p>
            <Link className="catalog-link" href={`${path}/reversals`}>
              Voids, refunds and correction history
            </Link>
          </p>
        )}
        <PostedReceipt sale={draft} />
      </WorkspaceShell>
    );
  }
  const owner = access.session.capabilities.includes("checkout:discount");
  const editable = !draft?.hasDiscount || owner;
  const canDiscount =
    owner &&
    draft?.discountEntryEnabled &&
    draft.payable != null &&
    draft.payable !== "0.00";
  const kind = query.kind === "product" ? "product" : "service";
  const q = inventorySearch(query.q);
  const [catalog, staff, savedSearch, staged] = await Promise.all([
    editable && draft ? checkoutItems(access.request, kind, q) : null,
    editable && draft
      ? readCheckout<CheckoutStaff[]>("sales/staff-options", access.request)
      : null,
    draft && !draft.appointmentId
      ? readWorkspaceState<{ id: string; term: string }>(
          checkoutCustomerCookie,
          access.session.csrfToken,
        )
      : null,
    draft && query.error
      ? readWorkspaceState<LineDraft>(
          checkoutLineCookie,
          access.session.csrfToken,
        )
      : null,
  ]);
  const people = staff?.status === "ready" ? staff.data : [];
  const customerTerm = savedSearch?.id === id ? savedSearch.term : "";
  const matches = customerTerm
    ? await readCustomers<CustomerPage>(
        `customers?${new URLSearchParams({ q: customerTerm, status: "active" })}`,
        access.request,
      )
    : null;
  const candidates = matches?.status === "ready" ? matches.data.items : [];
  const formDraft =
    staged?.id === id && staged.revision === draft?.revision ? staged : null;
  const error = checkoutError(
    staged?.id === id && !formDraft ? "checkout_stale" : query.error,
  );

  return (
    <WorkspaceShell section="checkout" {...access.session}>
      <Link className="catalog-link catalog-back" href={checkoutPath}>
        ← Checkout drafts
      </Link>
      <div className="workspace-heading catalog-heading">
        <div>
          <h1>Checkout draft</h1>
          {draft &&
            access.session.capabilities.includes("checkout:reverse") && (
              <details className="checkout-line">
                <summary>Abandon draft</summary>
                <form
                  className="workspace-editor"
                  action={abandonDraft.bind(
                    null,
                    id,
                    draft.revision,
                    randomUUID(),
                  )}
                >
                  <p>
                    This closes the draft permanently. No payment or stock
                    change will be recorded.
                    {draft.appointmentId
                      ? " The appointment can start a fresh checkout."
                      : ""}
                  </p>
                  <label className="workspace-field">
                    Reason
                    <input
                      name="reason"
                      required
                      minLength={3}
                      maxLength={250}
                    />
                  </label>
                  <label>
                    <input type="checkbox" name="confirm" required /> Close this
                    draft permanently
                  </label>
                  <button className="workspace-primary">
                    Confirm abandonment
                  </button>
                </form>
              </details>
            )}
          {query.abandon === "failed" && (
            <p role="alert">
              Could not close this draft. Review its status before retrying.
            </p>
          )}
          {historyLink}
          {draft?.appointmentId && (
            <Link
              className="catalog-link"
              href={`/workspace/appointments/${draft.appointmentId}`}
            >
              View linked appointment
            </Link>
          )}
        </div>
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {query.saved === "1" && (
        <p className="workspace-notice" role="status">
          Draft saved.
        </p>
      )}
      {draft ? (
        <div className="checkout-layout">
          <section
            className="workspace-panel workspace-editor checkout-cart catalog-editor"
            aria-labelledby="checkout-cart"
          >
            <h2 id="checkout-cart">Cart</h2>
            {draft.lines.length ? (
              <ul>
                {draft.lines.map((line) => (
                  <li key={line.id} className="checkout-line">
                    <div className="checkout-line-heading">
                      <strong>{line.name}</strong>
                      <strong>
                        {line.lineTotal === null
                          ? "Price required"
                          : formatCatalogPrice(draft.currency, line.lineTotal)}
                      </strong>
                    </div>
                    <p className="catalog-muted">
                      {line.quantity} {line.unit}
                      {line.unitPrice !== null &&
                        ` · ${formatCatalogPrice(draft.currency, line.unitPrice)} per ${line.unit}`}
                      {line.staffName &&
                        ` · ${line.kind === "service" ? "Staff" : "Seller"} ${line.staffName}`}
                    </p>
                    {line.fromAppointment && (
                      <span className="catalog-muted">
                        From the completed appointment
                      </span>
                    )}
                    {draft.hasDiscount && line.netAmount != null && (
                      <div className="checkout-savings">
                        {line.itemDiscount && (
                          <div>
                            <span>Item discount</span>
                            <span>
                              −{" "}
                              {formatCatalogPrice(
                                draft.currency,
                                line.itemDiscountAmount,
                              )}
                            </span>
                          </div>
                        )}
                        {line.allocatedBillDiscount !== "0.00" && (
                          <div>
                            <span>Bill discount share</span>
                            <span>
                              −{" "}
                              {formatCatalogPrice(
                                draft.currency,
                                line.allocatedBillDiscount,
                              )}
                            </span>
                          </div>
                        )}
                        <div>
                          <strong>Line net</strong>
                          <strong>
                            {formatCatalogPrice(draft.currency, line.netAmount)}
                          </strong>
                        </div>
                      </div>
                    )}
                    {draft.tax.mode !== "NONE" && (
                      <p>
                        {line.taxClass?.replaceAll("_", " ") ??
                          "Classification required"}
                      </p>
                    )}
                    {canDiscount && line.lineTotal !== "0.00" && (
                      <DiscountControls draft={draft} line={line} />
                    )}
                    {editable &&
                      (!line.fromAppointment || line.variablePrice) && (
                        <details
                          open={formDraft?.lineId === line.id || undefined}
                        >
                          <summary>Edit line</summary>
                          <CartLineForm
                            draft={draft}
                            line={line}
                            staff={people}
                            kind={kind}
                            q={q}
                            values={
                              formDraft?.lineId === line.id
                                ? formDraft.values
                                : undefined
                            }
                          />
                        </details>
                      )}
                    {editable && !line.fromAppointment && (
                      <form
                        action={removeCheckoutLine.bind(
                          null,
                          draft.id,
                          draft.revision,
                          line.id,
                        )}
                      >
                        <button
                          className="workspace-sign-out"
                          type="submit"
                          aria-label={`Remove ${line.name}`}
                        >
                          Remove
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Add services or retail products to this cart.</p>
            )}
            {canDiscount && <DiscountControls draft={draft} />}
            <Savings draft={draft} />
            {draft.taxIssue ? (
              <p className="workspace-notice workspace-error" role="alert">
                {checkoutError(draft.taxIssue)}
              </p>
            ) : (
              <TaxBreakdown sale={draft} />
            )}
            {!editable && (
              <p role="status" className="workspace-notice">
                Only the owner can change items or take payment on a discounted
                draft.
              </p>
            )}
            <div className="checkout-summary">
              <span>
                {draft.payable != null ? "Amount due" : "Priced subtotal"}
              </span>
              <strong>
                {formatCatalogPrice(
                  draft.currency,
                  draft.payable ?? draft.subtotal,
                )}
              </strong>
            </div>
            {editable &&
              draft.payable != null &&
              draft.lines.length > 0 &&
              draft.unpriced === 0 &&
              access.session.capabilities.includes("checkout:post") && (
                <Link className="workspace-primary" href={`${path}/payment`}>
                  Take payment
                </Link>
              )}
            {draft.unpriced > 0 && (
              <p className="catalog-muted">
                {draft.unpriced}{" "}
                {draft.unpriced === 1 ? "service needs" : "services need"} a
                price.
              </p>
            )}
          </section>

          {editable && (
            <section
              className="workspace-panel workspace-editor catalog-editor"
              aria-labelledby="checkout-add"
            >
              <h2 id="checkout-add">Add to cart</h2>
              <nav className="catalog-tabs" aria-label="Cart item types">
                <Link
                  href={cartPath(id, "service")}
                  aria-current={kind === "service" ? "page" : undefined}
                >
                  Services
                </Link>
                <Link
                  href={cartPath(id, "product")}
                  aria-current={kind === "product" ? "page" : undefined}
                >
                  Retail products
                </Link>
              </nav>
              <form action={path} method="get" className="catalog-search">
                {kind === "product" && (
                  <input type="hidden" name="kind" value="product" />
                )}
                <div className="workspace-field">
                  <label htmlFor="checkout-catalog-search">
                    {kind === "service"
                      ? "Search service name or code"
                      : "Search name, SKU, or barcode"}
                  </label>
                  <input
                    id="checkout-catalog-search"
                    type="search"
                    name="q"
                    maxLength={80}
                    defaultValue={q}
                    key={q}
                  />
                </div>
                <button className="workspace-sign-out" type="submit">
                  Search
                </button>
              </form>
              {catalog?.hasNext && (
                <p className="catalog-muted">
                  Search to find more specific matches.
                </p>
              )}
              {catalog?.items.length ? (
                <CartLineForm
                  key={`${kind}-${q}-${draft.revision}-${query.error}`}
                  draft={draft}
                  staff={people}
                  items={catalog.items}
                  kind={kind}
                  q={q}
                  requestId={randomUUID()}
                  values={
                    formDraft && !formDraft.lineId
                      ? formDraft.values
                      : undefined
                  }
                />
              ) : (
                <p>
                  {catalog
                    ? "No active items match this search."
                    : "Catalog items are temporarily unavailable."}
                </p>
              )}
              {staff?.status === "unavailable" && (
                <p role="alert">Staff choices are temporarily unavailable.</p>
              )}
            </section>
          )}
          <section
            className="workspace-panel workspace-editor catalog-editor"
            aria-labelledby="checkout-customer"
          >
            <div>
              <h2 id="checkout-customer">Customer</h2>
              <p>{draft.customerName ?? "Walk-in"}</p>
            </div>
            {!draft.appointmentId && (
              <>
                <form
                  action={searchCheckoutCustomers.bind(null, id)}
                  className="catalog-search"
                >
                  <div className="workspace-field">
                    <label htmlFor="checkout-customer-search">
                      Search by name or phone
                    </label>
                    <input
                      id="checkout-customer-search"
                      name="q"
                      type="search"
                      autoComplete="off"
                      maxLength={80}
                      defaultValue={customerTerm}
                      key={customerTerm}
                    />
                  </div>
                  <button className="workspace-sign-out" type="submit">
                    Find customer
                  </button>
                  {customerTerm && (
                    <button
                      className="catalog-link"
                      type="submit"
                      name="clear"
                      value="1"
                    >
                      Clear search
                    </button>
                  )}
                </form>
                {matches && (
                  <p className="catalog-muted" role="status">
                    {matches.status !== "ready"
                      ? "Customer search is temporarily unavailable."
                      : !candidates.length
                        ? "No active customers match."
                        : matches.data.hasNext
                          ? "Refine the search to find more specific matches."
                          : "Choose a customer below."}
                  </p>
                )}
                {(candidates.length > 0 || draft.customerId) && (
                  <form
                    action={chooseCustomer.bind(null, id, draft.revision)}
                    className="catalog-search"
                  >
                    <div className="workspace-field">
                      <label htmlFor="checkout-customer-id">
                        Customer for this draft
                      </label>
                      <select
                        id="checkout-customer-id"
                        name="customerId"
                        defaultValue={draft.customerId ?? ""}
                      >
                        <option value="">Walk-in</option>
                        {draft.customerId &&
                          !candidates.some(
                            (person) => person.id === draft.customerId,
                          ) && (
                            <option value={draft.customerId}>
                              {draft.customerName}
                            </option>
                          )}
                        {candidates.map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.displayName}
                            {person.phone ? ` · ${person.phone}` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button className="workspace-sign-out" type="submit">
                      Save customer
                    </button>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      ) : (
        <p className="workspace-panel" role="alert">
          This checkout draft is temporarily unavailable.
        </p>
      )}
    </WorkspaceShell>
  );
}
