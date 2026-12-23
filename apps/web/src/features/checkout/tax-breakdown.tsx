import { formatCatalogPrice } from "@/features/catalog/catalog";
import type { PrintableReceipt } from "./checkout";

export function TaxBreakdown({
  sale,
  thermal = false,
}: {
  sale: Pick<PrintableReceipt, "tax" | "currency">;
  thermal?: boolean;
}) {
  const { tax, currency } = sale;
  if (!tax || tax.mode === "NONE") return null;
  const row = thermal ? "thermal-row" : "checkout-line-heading";
  return (
    <dl className={thermal ? "thermal-discounts" : "checkout-savings"}>
      <div className={row}>
        <dt>Prices</dt>
        <dd>{tax.mode === "INCLUSIVE" ? "Tax included" : "Tax added"}</dd>
      </div>
      {tax.excluding !== null && (
        <>
          <div className={row}>
            <dt>Excluding tax</dt>
            <dd>{formatCatalogPrice(currency, tax.excluding)}</dd>
          </div>
          <div className={row}>
            <dt>Tax ({tax.rate}%)</dt>
            <dd>{formatCatalogPrice(currency, tax.amount)}</dd>
          </div>
        </>
      )}
    </dl>
  );
}
