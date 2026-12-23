import { formatCatalogPrice } from "@/features/catalog/catalog";
import type { PrintableReceipt, ReceiptAmounts } from "./checkout";

export function ReceiptLineDiscounts({
  line,
  currency,
  thermal = false,
}: {
  line: PrintableReceipt["lines"][number];
  currency: string;
  thermal?: boolean;
}) {
  const row = thermal ? "thermal-row" : "checkout-line-heading";
  const format = (amount: string) => formatCatalogPrice(currency, amount);
  return (
    <>
      {line.itemDiscountAmount !== "0.00" && (
        <div className={row}>
          <span>Item discount</span>
          <span>− {format(line.itemDiscountAmount)}</span>
        </div>
      )}
      {line.allocatedBillDiscount !== "0.00" && (
        <div className={row}>
          <span>Bill discount share</span>
          <span>− {format(line.allocatedBillDiscount)}</span>
        </div>
      )}
      {line.taxClass && line.taxAmount && (
        <div className={row}>
          <span>{line.taxClass.replaceAll("_", " ")} · Tax</span>
          <span>{format(line.taxAmount)}</span>
        </div>
      )}
      {line.netAmount !== null && (
        <div className={row}>
          <strong>After discounts</strong>
          <strong>{format(line.netAmount)}</strong>
        </div>
      )}
    </>
  );
}

export function ReceiptDiscounts({
  sale,
  thermal = false,
}: {
  sale: ReceiptAmounts;
  thermal?: boolean;
}) {
  if (!sale.hasDiscount) return null;
  const row = thermal ? "thermal-row" : "checkout-line-heading";
  const format = (amount: string) => formatCatalogPrice(sale.currency, amount);
  return (
    <dl className={thermal ? "thermal-discounts" : "checkout-savings"}>
      <div className={row}>
        <dt>Subtotal</dt>
        <dd>{format(sale.subtotal)}</dd>
      </div>
      <div className={row}>
        <dt>Item discounts</dt>
        <dd>− {format(sale.itemDiscountTotal)}</dd>
      </div>
      <div className={row}>
        <dt>Bill discount</dt>
        <dd>− {format(sale.billDiscountAmount)}</dd>
      </div>
      <div className={row}>
        <dt>You saved</dt>
        <dd>{format(sale.totalDiscount)}</dd>
      </div>
    </dl>
  );
}
