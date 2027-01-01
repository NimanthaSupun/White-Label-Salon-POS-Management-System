import { ApplyAdvance } from "@/features/checkout/apply-advance";
import { readCustomers } from "@/features/customers/customer-access";
import { readInventory } from "@/features/inventory/inventory-access";
import { TaxBreakdown } from "@/features/checkout/tax-breakdown";
import { Savings } from "@/features/checkout/discount-controls";
import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import {
  checkoutAccess,
  readCheckout,
} from "@/features/checkout/checkout-access";
import {
  checkoutError,
  checkoutIdPattern,
  checkoutPath,
  paymentAmountPattern,
  paymentCookie,
  tenders,
  type CheckoutDraft,
  type PaymentAttempt,
} from "@/features/checkout/checkout";
import { postSale } from "@/features/checkout/post-sale";
import { readWorkspaceState } from "@/features/workspace/browser-state";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Take payment | Salon POS" };
export const instant = false;

export default async function CheckoutPayment({
  params,
  searchParams,
}: PageProps<"/workspace/checkout/[id]/payment">) {
  const [access, { id }, query] = await Promise.all([
    checkoutAccess(),
    params,
    searchParams,
  ]);
  if (!checkoutIdPattern.test(id)) notFound();
  const cart = `${checkoutPath}/${id}` as const;
  const path = `${cart}/payment` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.session.capabilities.includes("checkout:post")) redirect(cart);
  const result = await readCheckout<CheckoutDraft>(
    `sales/${id}`,
    access.request,
  );
  if (result.status === "missing") notFound();
  if (result.status === "unavailable")
    return <WorkspaceUnavailable path={path} />;
  const draft = result.data;
  if (draft.status === "POSTED")
    redirect(query.error ? `${cart}?error=checkout_posted` : cart);
  if (
    draft.hasDiscount &&
    !access.session.capabilities.includes("checkout:discount")
  )
    return (
      <WorkspaceShell section="checkout" {...access.session}>
        <Link className="catalog-link catalog-back" href={cart}>
          ← Checkout draft
        </Link>
        <h1>Payment requires the owner</h1>
        <p className="workspace-notice" role="status">
          Only the owner can take payment on a discounted draft.
        </p>
      </WorkspaceShell>
    );
  if (draft.taxIssue) redirect(cart);
  if (!draft.lines.length || draft.unpriced || draft.payable == null)
    redirect(`${cart}?error=checkout_incomplete`);
  const preview =
    access.session.capabilities.includes("inventory:valuation") &&
    draft.lines.some((l) => l.kind === "service")
      ? await readInventory<{
          usage: {
            lineId: string;
            ingredientId: string;
            product: string;
            sku: string;
            service: string;
            standard: string;
            unit: string;
          }[];
        }>(`stock/recipes?saleId=${id}`, access.request)
      : null;
  type Quote = {
    passId: string;
    lineId: string;
    name: string;
    bonus: boolean;
    service: string;
    expires: string;
    left: number;
    amount: string;
    total: string;
    due: string;
    tax: string;
  };
  const offers =
    draft.customerId && !draft.hasDiscount
      ? await readCheckout<Quote[]>(`sales/${id}/packages`, access.request)
      : null;
  const quotes = offers?.status === "ready" ? offers.data : [];
  const key = (q: Quote) =>
    [q.passId, q.lineId, q.bonus ? "bonus" : "paid"].join(":");
  const selected = quotes.find((q) => key(q) === query.session);
  const points = draft.customerId
    ? await readCustomers<{ available: string }>(
        `customers/${draft.customerId}/points`,
        access.request,
      )
    : null;
  const balance = draft.customerId
    ? await readCustomers<{ available: string }>(
        `customers/${draft.customerId}/advances/balance`,
        access.request,
      )
    : null;
  const error = checkoutError(query.error);
  const attempt = error
    ? await readWorkspaceState<PaymentAttempt>(
        paymentCookie,
        access.session.csrfToken,
      )
    : null;
  const saved = attempt?.revision === draft.revision ? attempt : null;
  return (
    <WorkspaceShell section="checkout" {...access.session}>
      <Link className="catalog-link catalog-back" href={cart}>
        ← Checkout draft
      </Link>
      <div className="workspace-heading catalog-heading">
        <h1>Take payment</h1>
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      <section
        className="workspace-panel workspace-editor catalog-editor"
        aria-labelledby="payment-total"
      >
        {offers?.status === "unavailable" && (
          <p role="alert">
            Package eligibility unavailable. Check before charging.
          </p>
        )}
        {query.session && !selected && (
          <p role="alert">
            This session is no longer available. Review before collecting
            payment.
          </p>
        )}
        {quotes.length > 0 && (
          <form action={path} className="workspace-editor">
            <label className="workspace-field">
              Prepaid session
              <select
                name="session"
                defaultValue={selected ? key(selected) : ""}
              >
                <option value="">Pay without a package</option>
                {quotes.map((q) => (
                  <option key={key(q)} value={key(q)}>
                    {q.name} · {q.service} ·{" "}
                    {q.bonus ? "Complimentary" : "LKR " + q.amount} · {q.left}{" "}
                    left · expires {q.expires}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="workspace-primary">
              Review payment
            </button>
          </form>
        )}
        {selected ? (
          <p className="workspace-notice">
            {selected.name} · {selected.service} ·{" "}
            {selected.bonus
              ? "Complimentary session"
              : "Prepaid LKR " + selected.amount}{" "}
            · Tax LKR {selected.tax}
          </p>
        ) : (
          <>
            <Savings draft={draft} />
            <TaxBreakdown sale={draft} />
          </>
        )}
        <div className="checkout-summary">
          <h2 id="payment-total">Invoice total</h2>
          <strong>
            {formatCatalogPrice(
              draft.currency,
              selected?.total ?? draft.payable,
            )}
          </strong>
        </div>
        <p>{draft.customerName ?? "Walk-in"}</p>
        <form
          key={draft.revision + (selected ? key(selected) : "")}
          className="checkout-payment-form"
          action={postSale.bind(
            null,
            id,
            draft.revision,
            draft.taxPolicyId,
            saved?.requestId ?? randomUUID(),
          )}
        >
          {selected && (
            <>
              <input type="hidden" name="session" value={key(selected)} />
              <strong>Remaining to collect · LKR {selected.due}</strong>
            </>
          )}
          {preview?.status === "unavailable" && (
            <p role="alert">
              Usage preview unavailable. Standard quantities apply.
            </p>
          )}
          {preview?.status === "ready" && preview.data.usage.length > 0 && (
            <fieldset className="checkout-payment-method">
              <legend>Back-bar materials</legend>
              <p>
                Leave blank to use the standard total. Enter actual totals and a
                reason for changes. Re-enter changes after a failed attempt.
              </p>
              {preview.data.usage.map((u) => {
                const key = u.lineId + ":" + u.ingredientId;
                return (
                  <div className="workspace-field" key={key}>
                    <label htmlFor={key}>
                      {u.service} · {u.product} ({u.sku}) · Standard{" "}
                      {u.standard} {u.unit}
                    </label>
                    <input
                      id={key}
                      name={"actual:" + key}
                      type="number"
                      min="0.001"
                      step="0.001"
                      placeholder={"Actual total in " + u.unit}
                    />
                    <label htmlFor={"reason:" + key}>Reason for change</label>
                    <input
                      id={"reason:" + key}
                      name={"reason:" + key}
                      minLength={3}
                      maxLength={250}
                    />
                  </div>
                );
              })}
            </fieldset>
          )}
          {(selected?.due ?? draft.payable) === "0.00" ? (
            <p>This sale has a zero balance.</p>
          ) : (
            <>
              {balance && balance.status !== "ready" && (
                <p role="alert">
                  Advance balance unavailable. Verify customer credit before
                  collecting payment.
                </p>
              )}
              {points && points.status !== "ready" && (
                <p role="alert">Loyalty balance unavailable.</p>
              )}
              <ApplyAdvance
                total={selected?.due ?? draft.payable}
                available={
                  !selected && balance?.status === "ready"
                    ? balance.data.available
                    : "0.00"
                }
                points={
                  points?.status === "ready" ? points.data.available : "0"
                }
              />
              <p>
                Enter the amount for each payment method used. Record card and
                bank payments after confirmation.
              </p>
              {tenders.map((tender) => {
                const cash = tender.method === "CASH";
                return (
                  <fieldset
                    key={tender.method}
                    className="checkout-payment-method"
                  >
                    <legend>{tender.label}</legend>
                    <div className="workspace-field">
                      <label htmlFor={tender.amount}>
                        {tender.label} amount ({draft.currency})
                      </label>
                      <input
                        id={tender.amount}
                        name={tender.amount}
                        inputMode="decimal"
                        pattern={paymentAmountPattern}
                        maxLength={15}
                        defaultValue={saved?.values[tender.amount]}
                      />
                    </div>
                    <div className="workspace-field">
                      <label htmlFor={tender.detail}>
                        {cash
                          ? "Cash received (optional)"
                          : tender.method === "CARD"
                            ? "Terminal transaction reference"
                            : "Bank transaction reference"}
                      </label>
                      <input
                        id={tender.detail}
                        name={tender.detail}
                        inputMode={cash ? "decimal" : undefined}
                        pattern={cash ? paymentAmountPattern : undefined}
                        maxLength={cash ? 15 : 40}
                        autoComplete="off"
                        defaultValue={
                          cash ? saved?.values[tender.detail] : undefined
                        }
                      />
                    </div>
                  </fieldset>
                );
              })}
            </>
          )}
          <button type="submit" className="workspace-primary">
            Post sale
          </button>
        </form>
      </section>
    </WorkspaceShell>
  );
}
