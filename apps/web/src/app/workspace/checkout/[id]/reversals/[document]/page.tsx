import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import {
  checkoutAccess,
  readCheckout,
} from "@/features/checkout/checkout-access";
import { checkoutIdPattern, checkoutPath } from "@/features/checkout/checkout";
import { PrintReceiptButton } from "@/features/checkout/print-receipt-button";
import { WorkspaceUnavailable } from "@/features/workspace/workspace-shell";
import "../../print/receipt.css";

export const instant = false;
export const metadata = {
  title: "Correction receipt | Salon POS",
  robots: { index: false, follow: false },
};
type Correction = {
  number: string;
  kind: string;
  original: string;
  currency: string;
  createdAt: string;
  total: string;
  mode: string;
  rate: string;
  tax: string;
  lines: {
    name: string;
    quantity: string;
    unit: string;
    amount: string;
    tax: string;
    taxClass: string | null;
    itemDiscount: string;
    billDiscount: string;
  }[];
  payments: { method: string; amount: string }[];
};

export default async function CorrectionReceipt({
  params,
}: PageProps<"/workspace/checkout/[id]/reversals/[document]">) {
  const [{ id, document }, access] = await Promise.all([
    params,
    checkoutAccess(),
  ]);
  if (!checkoutIdPattern.test(id) || !checkoutIdPattern.test(document))
    notFound();
  const path = `${checkoutPath}/${id}/reversals` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.session.capabilities.includes("checkout:reverse"))
    redirect(checkoutPath);
  const result = await readCheckout<Correction>(
    `sales/${id}/reversals/${document}/receipt`,
    access.request,
  );
  if (result.status === "missing") notFound();
  if (result.status !== "ready") return <WorkspaceUnavailable path={path} />;
  const r = result.data;
  const price = (value: string) => formatCatalogPrice(r.currency, value);
  return (
    <main className="thermal-preview" data-paper-width="80">
      <header className="thermal-toolbar">
        <Link className="thermal-back" href={path}>
          ← Correction history
        </Link>
        <h1>Correction receipt</h1>
        <PrintReceiptButton />
      </header>
      <article className="thermal-paper">
        <header className="thermal-identity">
          <h2>
            {r.kind === "VOID" ? "Sale void" : "Refund"} · {r.number}
          </h2>
          <p>Original {r.original}</p>
          <time>
            {new Date(r.createdAt).toLocaleString("en-GB", {
              timeZone: "Asia/Colombo",
            })}
          </time>
        </header>
        <ul className="thermal-section thermal-items">
          {r.lines.map((l, index) => (
            <li key={index}>
              <strong>{l.name}</strong>
              <div className="thermal-row">
                <span>
                  {l.quantity} {l.unit}
                </span>
                <span>{price(l.amount)}</span>
              </div>
              {l.itemDiscount !== "0.00" && (
                <p>Item discount share {price(l.itemDiscount)}</p>
              )}
              {l.billDiscount !== "0.00" && (
                <p>Bill discount share {price(l.billDiscount)}</p>
              )}
              {r.mode !== "NONE" && (
                <p>
                  {l.taxClass} · Tax {price(l.tax)}
                </p>
              )}
            </li>
          ))}
        </ul>
        <div className="thermal-section thermal-summary">
          {r.mode !== "NONE" && (
            <p>
              Tax reversed ({r.rate}%) {price(r.tax)}
            </p>
          )}
          <strong className="thermal-total">
            Total reversed {price(r.total)}
          </strong>
          {r.payments.map((p) => (
            <div className="thermal-row" key={p.method}>
              <span>{p.method.replaceAll("_", " ")}</span>
              <span>{price(p.amount)}</span>
            </div>
          ))}
        </div>
      </article>
    </main>
  );
}
