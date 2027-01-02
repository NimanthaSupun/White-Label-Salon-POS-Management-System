import { DocumentLink } from "@/features/document-link";
import { TaxBreakdown } from "@/features/checkout/tax-breakdown";
import { ReceiptLineDiscounts, ReceiptDiscounts } from "./receipt-discounts";
import Link from "next/link";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import { checkoutPath, tenders, type CheckoutDraft } from "./checkout";

const salonTime = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

export function PostedReceipt({ sale }: { sale: CheckoutDraft }) {
  const format = (amount: string) => formatCatalogPrice(sale.currency, amount);
  return (
    <>
      <Link
        className="catalog-link catalog-back"
        href={`${checkoutPath}?status=posted`}
      >
        ← Posted sales
      </Link>
      <div className="workspace-heading catalog-heading">
        <div>
          <h1>Receipt {sale.receiptNumber}</h1>
          <p>
            {sale.customerName ?? "Walk-in"}
            {sale.postedAt && ` · ${salonTime.format(new Date(sale.postedAt))}`}
          </p>
          {sale.appointmentId && (
            <Link
              className="catalog-link"
              href={`/workspace/appointments/${sale.appointmentId}`}
            >
              View linked appointment
            </Link>
          )}
        </div>
        <Link
          className="workspace-primary"
          href={`${checkoutPath}/${sale.id}/print`}
          prefetch={false}
        >
          Print receipt
        </Link>
      </div>
      <DocumentLink kind="receipt" id={sale.id} />
      <div className="checkout-layout">
        <section
          className="workspace-panel workspace-editor checkout-cart catalog-editor"
          aria-labelledby="receipt-items"
        >
          <h2 id="receipt-items">Items</h2>
          <ul>
            {sale.lines.map((line) => (
              <li key={line.id} className="checkout-line">
                <div className="checkout-line-heading">
                  <strong>{line.name}</strong>
                  <strong>
                    {line.lineTotal !== null && format(line.lineTotal)}
                  </strong>
                </div>
                <p className="catalog-muted">
                  {line.quantity} {line.unit}
                  {line.unitPrice !== null &&
                    ` · ${format(line.unitPrice)} per ${line.unit}`}
                  {line.staffName && ` · ${line.staffName}`}
                </p>
                {(sale.hasDiscount || line.taxClass) && (
                  <ReceiptLineDiscounts line={line} currency={sale.currency} />
                )}
              </li>
            ))}
          </ul>
          <ReceiptDiscounts sale={sale} />
          <TaxBreakdown sale={sale} />
          <div className="checkout-summary">
            <span>{sale.hasDiscount ? "Total payable" : "Total"}</span>
            <strong>{sale.total !== null && format(sale.total)}</strong>
          </div>
        </section>
        <section
          className="workspace-panel workspace-editor checkout-cart catalog-editor"
          aria-labelledby="receipt-payments"
        >
          <h2 id="receipt-payments">Payments</h2>
          {sale.earnedPoints && <p>Points earned · {sale.earnedPoints}</p>}
          {sale.payments.length ? (
            <ul>
              {sale.payments.map((payment) => (
                <li key={payment.method} className="checkout-line">
                  <div className="checkout-line-heading">
                    <strong>
                      {payment.method === "VOUCHER"
                        ? "Gift voucher"
                        : payment.method === "POINTS"
                          ? "Loyalty points"
                          : payment.method === "ADVANCE"
                            ? "Advance applied"
                            : tenders.find(
                                ({ method }) => method === payment.method,
                              )?.label}
                    </strong>
                    <strong>{format(payment.amount)}</strong>
                  </div>
                  {payment.cashTendered !== null && payment.change !== null && (
                    <p className="catalog-muted">
                      Cash received {format(payment.cashTendered)} · Change{" "}
                      {format(payment.change)}
                    </p>
                  )}
                  {["CARD", "BANK_TRANSFER"].includes(payment.method) &&
                    payment.reference && (
                      <p className="catalog-muted">
                        Reference {payment.reference}
                      </p>
                    )}
                </li>
              ))}
            </ul>
          ) : (
            <p>No payment was due.</p>
          )}
        </section>
      </div>
    </>
  );
}
