import { TaxBreakdown } from "@/features/checkout/tax-breakdown";
import { brandImage } from "@/lib/brand-image";
import {
  ReceiptLineDiscounts,
  ReceiptDiscounts,
} from "@/features/checkout/receipt-discounts";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import {
  checkoutAccess,
  readCheckout,
} from "@/features/checkout/checkout-access";
import {
  checkoutIdPattern,
  checkoutPath,
  tenders,
  type PrintableReceipt,
} from "@/features/checkout/checkout";
import { PrintReceiptButton } from "@/features/checkout/print-receipt-button";
import { WorkspaceUnavailable } from "@/features/workspace/workspace-shell";
import "./receipt.css";

export const metadata: Metadata = {
  title: "Print receipt | Salon POS",
  robots: { index: false, follow: false },
};
export const instant = false;

const paperWidths = ["58", "80"] as const;
const salonTime = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

function ReceiptPaper({ receipt }: { receipt: PrintableReceipt }) {
  const { salon, lines, payments, receiptNumber, postedAt, total } = receipt;
  const logo = brandImage(salon?.logoUrl, "logo");
  const format = (amount: string) =>
    formatCatalogPrice(receipt.currency, amount);
  return (
    <article className="thermal-paper" aria-labelledby="thermal-heading">
      <header className="thermal-identity">
        {logo && (
          <Image
            className="thermal-logo"
            src={logo}
            width={114}
            height={64}
            alt=""
            loading="eager"
            unoptimized
          />
        )}
        <h2 id="thermal-heading">{salon?.businessName || "Salon POS"}</h2>
        {salon?.address && <p className="thermal-address">{salon.address}</p>}
        {salon?.phone && <p>{salon.phone}</p>}
        {salon?.brNumber && <p>Business reg. {salon.brNumber}</p>}
      </header>

      <div className="thermal-section thermal-reference">
        <strong>Receipt {receiptNumber}</strong>
        <time dateTime={postedAt}>{salonTime.format(new Date(postedAt))}</time>
      </div>

      <section className="thermal-section" aria-label="Items">
        <ul className="thermal-items">
          {lines.map((line) => (
            <li key={line.id}>
              <strong>{line.name}</strong>
              <div className="thermal-row">
                <span className="thermal-item-detail">
                  {line.quantity} {line.unit}
                  {line.unitPrice !== null && ` × ${format(line.unitPrice)}`}
                </span>
                <strong>
                  {line.lineTotal !== null && format(line.lineTotal)}
                </strong>
              </div>
              {(receipt.hasDiscount || line.taxClass) && (
                <ReceiptLineDiscounts
                  line={line}
                  currency={receipt.currency}
                  thermal
                />
              )}
            </li>
          ))}
        </ul>
      </section>

      <div className="thermal-section thermal-summary">
        <ReceiptDiscounts sale={receipt} thermal />
        <TaxBreakdown sale={receipt} thermal />
        <div className="thermal-row thermal-total">
          <strong>{receipt.hasDiscount ? "Total payable" : "Total"}</strong>
          <strong>{format(total)}</strong>
        </div>
      </div>

      <section className="thermal-section" aria-labelledby="thermal-payments">
        <h3 id="thermal-payments">Payments</h3>
        {receipt.earnedPoints && <p>Points earned · {receipt.earnedPoints}</p>}
        {payments.length ? (
          <ul className="thermal-items">
            {payments.map((payment) => (
              <li key={payment.method}>
                <div className="thermal-row">
                  <span>
                    {payment.method === "VOUCHER"
                      ? "Gift voucher"
                      : payment.method === "POINTS"
                        ? "Loyalty points"
                        : payment.method === "ADVANCE"
                          ? "Advance applied"
                          : tenders.find(
                              ({ method }) => method === payment.method,
                            )?.label}
                  </span>
                  <span>{format(payment.amount)}</span>
                </div>
                {payment.cashTendered !== null && (
                  <div className="thermal-row">
                    <span>Cash received</span>
                    <span>{format(payment.cashTendered)}</span>
                  </div>
                )}
                {payment.change !== null && (
                  <div className="thermal-row">
                    <span>Change</span>
                    <span>{format(payment.change)}</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>No payment due.</p>
        )}
      </section>
    </article>
  );
}

export default async function ReceiptPrintPage({
  params,
  searchParams,
}: PageProps<"/workspace/checkout/[id]/print">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!checkoutIdPattern.test(id)) notFound();
  const sale = `${checkoutPath}/${id}` as const;
  const path = `${sale}/print` as const;
  const width = query.width === "58" ? "58" : "80";
  const current = `${path}?width=${width}` as const;
  const access = await checkoutAccess();
  if (!access) return <WorkspaceUnavailable path={current} />;

  const result = await readCheckout<PrintableReceipt>(
    `sales/${id}/receipt`,
    access.request,
  );
  if (result.status === "missing") notFound();

  return (
    <main className="thermal-preview" data-paper-width={width}>
      <header className="thermal-toolbar">
        <Link className="thermal-back" href={sale}>
          ← Back to sale
        </Link>
        <h1>Receipt print preview</h1>
        {result.status === "ready" ? (
          <>
            <div className="thermal-actions">
              <nav aria-label="Receipt paper width">
                {paperWidths.map((option) => (
                  <Link
                    key={option}
                    href={`${path}?width=${option}`}
                    prefetch={false}
                    aria-current={option === width ? "page" : undefined}
                  >
                    {option} mm
                  </Link>
                ))}
              </nav>
              <PrintReceiptButton />
            </div>
            <p>
              Choose {width} mm paper in the print dialog and turn off headers
              and footers.
            </p>
            <noscript>
              <p>Use your browser menu to print this receipt.</p>
            </noscript>
          </>
        ) : (
          <>
            <p role="alert">This receipt is temporarily unavailable.</p>
            <Link className="thermal-back" href={current} prefetch={false}>
              Try again
            </Link>
          </>
        )}
      </header>
      {result.status === "ready" && <ReceiptPaper receipt={result.data} />}
    </main>
  );
}
