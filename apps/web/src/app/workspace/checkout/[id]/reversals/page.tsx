import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import {
  checkoutAccess,
  readCheckout,
} from "@/features/checkout/checkout-access";
import { checkoutIdPattern, checkoutPath } from "@/features/checkout/checkout";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";
import {
  changeWindow,
  confirmCorrection,
} from "@/features/checkout/reversal-actions";
export const instant = false;
export const metadata = { title: "Voids and refunds | Salon POS" };
type Review = {
  receiptNumber: string;
  currency: string;
  total: string;
  remaining: string;
  days: number;
  canVoid: boolean;
  canRefund: boolean;
  history: {
    id: string;
    kind: string;
    reason: string;
    actor: { email: string };
    total: string;
    createdAt: string;
    number: string;
  }[];
  lines: {
    lineId: string;
    name: string;
    quantity: string;
    remaining: string;
    balance: string;
    original: string;
    service: boolean;
    unit: string;
  }[];
  payments: {
    paymentId: string;
    packageCredit?: boolean;
    method: string;
    remaining: string;
    original: string;
  }[];
};
type Quote = {
  revision: string;
  total: string;
  entries: {
    lineId: string;
    amount: string;
    tax: string;
    quantity: string;
    disposition: string;
  }[];
};
const errors: Record<string, string> = {
  window: "Check the refund window and try again.",
  balance:
    "Balances or eligibility changed, or payment amounts did not reconcile. Check history and review again.",
  fields: "Review quantities, payment references, confirmation and reason.",
  save: "Could not confirm the correction. Check history before retrying. Do not return funds twice.",
};
const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});
export default async function Reversals({
  params,
  searchParams,
}: PageProps<"/workspace/checkout/[id]/reversals">) {
  const [access, { id }, query] = await Promise.all([
    checkoutAccess(),
    params,
    searchParams,
  ]);
  if (!checkoutIdPattern.test(id)) notFound();
  const sale = `${checkoutPath}/${id}` as const;
  const path = `${sale}/reversals` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.session.capabilities.includes("checkout:reverse")) redirect(sale);
  const result = await readCheckout<Review>(
    `sales/${id}/reversals`,
    access.request,
  );
  if (result.status === "missing") notFound();
  if (result.status !== "ready") return <WorkspaceUnavailable path={path} />;
  const data = result.data;
  const kind = query.kind === "VOID" ? "VOID" : "REFUND";
  const full = kind === "VOID";
  const selected = data.lines.flatMap((line, i) => {
    const quantity = full ? line.quantity : query["q" + i];
    const disposition = line.service ? "SERVICE" : query["d" + i];
    return quantity ? [{ lineId: line.lineId, quantity, disposition }] : [];
  });
  let quote: Quote | undefined;
  if (query.kind) {
    const params = new URLSearchParams({
      kind,
      selection: JSON.stringify(
        selected.map((l) => [l.lineId, l.quantity, l.disposition]),
      ),
    });
    const response = await sessionApiRequest(
      `sales/${id}/reversals/preview?${params}`,
      access.request,
    );
    if (response?.ok)
      quote = ((await response.json()) as { preview: Quote }).preview;
  }
  const price = (v: string) => formatCatalogPrice(data.currency, v);
  const tenders = data.payments.filter(
    (p) => p.remaining !== "0.00" && (full || !p.packageCredit),
  );
  return (
    <WorkspaceShell section="checkout" {...access.session}>
      <Link className="catalog-link catalog-back" href={sale}>
        ← Receipt {data.receiptNumber}
      </Link>
      <div className="workspace-heading">
        <h1>Voids and refunds</h1>
      </div>
      <div className="checkout-summary">
        <span>Original {price(data.total)}</span>
        <strong>After corrections {price(data.remaining)}</strong>
      </div>
      {query.error && (
        <p className="workspace-notice workspace-error" role="alert">
          {errors[String(query.error)] ?? errors.save}
        </p>
      )}
      {query.kind && !quote && (
        <p className="workspace-notice workspace-error" role="alert">
          Could not preview. Check eligible quantities and select a disposition
          for each product.
        </p>
      )}
      {query.saved && (
        <p className="workspace-notice">Salon refund window updated.</p>
      )}
      <div className="checkout-layout">
        <section className="workspace-panel workspace-editor catalog-editor">
          {quote ? (
            <form
              className="workspace-editor"
              action={confirmCorrection.bind(
                null,
                id,
                {
                  kind,
                  lines: selected,
                  revision: quote.revision,
                  requestId: randomUUID(),
                },
                tenders.map((p) => p.paymentId),
              )}
            >
              <h2>Review {full ? "full void" : "refund"}</h2>
              {quote.entries.map((e) => (
                <div className="checkout-line" key={e.lineId}>
                  <strong>
                    {data.lines.find((l) => l.lineId === e.lineId)?.name} ×{" "}
                    {e.quantity}
                  </strong>
                  <span>
                    {e.disposition.replaceAll("_", " ")} · {price(e.amount)}
                  </span>
                  <span>Tax reversed {price(e.tax)}</span>
                </div>
              ))}
              <h2>Total to reverse {price(quote.total)}</h2>
              <p>
                Use the original payment methods. Leave unused methods blank.
                Voucher and point amounts return to their original balances.
                Advance amounts go back to customer credit. This form records
                the correction only.
              </p>
              {quote.total !== "0.00" &&
                tenders.map((p) => (
                  <fieldset className="checkout-line" key={p.paymentId}>
                    <label className="workspace-field">
                      {p.method.replaceAll("_", " ")} · up to{" "}
                      {price(p.remaining)}
                      <input
                        name={p.paymentId}
                        type="number"
                        min="0.01"
                        step="0.01"
                        max={p.remaining}
                        defaultValue={
                          full
                            ? p.remaining
                            : tenders.length === 1
                              ? quote.total
                              : ""
                        }
                      />
                    </label>
                    {["CARD", "BANK_TRANSFER"].includes(p.method) && (
                      <label className="workspace-field">
                        Refund or cancellation reference if used
                        <input
                          name={"ref" + p.paymentId}
                          minLength={5}
                          maxLength={40}
                          placeholder="Never enter card numbers"
                        />
                      </label>
                    )}
                  </fieldset>
                ))}
              <label className="workspace-field">
                Internal reason
                <input required name="reason" minLength={3} maxLength={250} />
              </label>
              <label>
                <input type="checkbox" required name="confirm" /> I confirm any
                external refunds or cancellations are complete. Advance amounts
                will return to customer credit.
              </label>
              <button className="workspace-primary">
                Record {full ? "void" : "refund"}
              </button>
              <Link className="catalog-link" href={path}>
                Cancel review
              </Link>
            </form>
          ) : (
            <>
              <h2>Original items</h2>
              {data.lines.map((l) => (
                <div key={l.lineId} className="checkout-line">
                  <strong>
                    {l.name} · {price(l.original)}
                  </strong>
                  <span>
                    {l.service
                      ? "Service · void only"
                      : `${l.remaining} of ${l.quantity} ${l.unit} remaining · ${price(l.balance)}`}
                  </span>
                </div>
              ))}
              {!data.canRefund && !data.canVoid && (
                <p>No further corrections are eligible.</p>
              )}
              {(["REFUND", "VOID"] as const).map((action) => {
                const isVoid = action === "VOID";
                if (isVoid ? !data.canVoid : !data.canRefund) return null;
                return (
                  <details key={action} className="checkout-line">
                    <summary>
                      {isVoid ? "Void entire sale" : "Refund products"}
                    </summary>
                    <form
                      method="get"
                      action={path}
                      className="workspace-editor"
                    >
                      <input type="hidden" name="kind" value={action} />
                      <p>
                        {isVoid
                          ? "For a same-day posting error only. All items and payments will be reversed."
                          : "Leave quantities blank for items you are keeping. Only sellable returns increase stock."}
                      </p>
                      {data.lines.map((l, i) =>
                        l.service || l.remaining === "0" ? null : (
                          <fieldset className="checkout-line" key={l.lineId}>
                            <legend>
                              {l.name} · {l.remaining} {l.unit}
                            </legend>
                            {!isVoid && (
                              <label className="workspace-field">
                                Quantity
                                <input
                                  name={"q" + i}
                                  type="number"
                                  step="0.001"
                                  min="0.001"
                                  max={l.remaining}
                                />
                              </label>
                            )}
                            <label className="workspace-field">
                              Stock disposition
                              <select name={"d" + i} required={isVoid}>
                                <option value="">Select disposition</option>
                                <option value="RESTOCK">
                                  Sellable · restore stock
                                </option>
                                <option value="DAMAGED">
                                  Damaged · no stock change
                                </option>
                                <option value="NOT_RETURNED">
                                  Not returned · no stock change
                                </option>
                              </select>
                            </label>
                          </fieldset>
                        ),
                      )}
                      <button className="workspace-primary">
                        Preview {isVoid ? "void" : "refund"}
                      </button>
                    </form>
                  </details>
                );
              })}
            </>
          )}
        </section>
        <section className="workspace-panel workspace-editor">
          <h2>Payment balances</h2>
          {data.payments.map((p) => (
            <p key={p.paymentId}>
              {p.method.replaceAll("_", " ")} · {price(p.remaining)} of{" "}
              {price(p.original)}
            </p>
          ))}
          <h2>Correction history</h2>
          {!data.history.length && <p>No corrections recorded.</p>}
          {data.history.map((h) => (
            <article key={h.id} className="checkout-line">
              <Link className="catalog-link" href={`${path}/${h.id}`}>
                {h.number} · {h.kind} · {price(h.total)}
              </Link>
              <span>
                {date.format(new Date(h.createdAt))} · {h.actor.email}
              </span>
              <p>{h.reason}</p>
            </article>
          ))}
          <details className="checkout-line">
            <summary>Salon refund window · {data.days} days</summary>
            <form
              className="workspace-editor"
              action={changeWindow.bind(null, id)}
            >
              <p>
                Applies to every sale, including earlier purchases. Zero allows
                same-day returns only. Dates use Sri Lanka time.
              </p>
              <label className="workspace-field">
                Days after sale
                <input
                  required
                  name="days"
                  type="number"
                  min="0"
                  max="365"
                  defaultValue={data.days}
                />
              </label>
              <button className="workspace-primary">Save salon window</button>
            </form>
          </details>
        </section>
      </div>
    </WorkspaceShell>
  );
}
