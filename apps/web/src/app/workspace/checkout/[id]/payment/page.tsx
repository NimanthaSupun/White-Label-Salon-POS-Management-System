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
        <Savings draft={draft} />
        <TaxBreakdown sale={draft} />
        <div className="checkout-summary">
          <h2 id="payment-total">Amount due</h2>
          <strong>{formatCatalogPrice(draft.currency, draft.payable)}</strong>
        </div>
        <p>{draft.customerName ?? "Walk-in"}</p>
        <form
          key={draft.revision}
          className="checkout-payment-form"
          action={postSale.bind(
            null,
            id,
            draft.revision,
            draft.taxPolicyId,
            saved?.requestId ?? randomUUID(),
          )}
        >
          {draft.payable === "0.00" ? (
            <p>This sale has a zero balance.</p>
          ) : (
            <>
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
