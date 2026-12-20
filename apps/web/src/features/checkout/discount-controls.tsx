import { formatCatalogPrice } from "@/features/catalog/catalog";
import {
  paymentAmountPattern,
  type CheckoutDraft,
  type CheckoutLine,
} from "./checkout";
import { saveDiscount } from "./checkout-actions";

export function DiscountControls({
  draft,
  line,
}: {
  draft: CheckoutDraft;
  line?: CheckoutLine;
}) {
  const current = line ? line.itemDiscount : draft.billDiscount;
  const scope = line ? "item" : "bill";
  const action = (remove: boolean) =>
    saveDiscount.bind(null, draft.id, draft.revision, line?.id ?? null, remove);
  return (
    <details className="checkout-discount" key={draft.revision}>
      <summary>
        {current ? "Edit" : "Add"} {scope} discount
      </summary>
      <form action={action(false)} className="discount-fields">
        <label className="workspace-field">
          Discount type
          <select name="kind" defaultValue={current?.kind ?? "PERCENTAGE"}>
            <option value="PERCENTAGE">Percentage (%)</option>
            <option value="FIXED_AMOUNT">
              Fixed amount ({draft.currency})
            </option>
          </select>
        </label>
        <label className="workspace-field">
          Value
          <input
            name="value"
            inputMode="decimal"
            pattern={paymentAmountPattern}
            required
            defaultValue={current?.value}
          />
        </label>
        <p className="catalog-muted checkout-wide">
          {line
            ? "A fixed amount applies once to this entire line."
            : "Applied after item discounts."}{" "}
          Leave at least {draft.currency} 0.01 payable.
        </p>
        <Reason initial={current?.reason} />
        <button type="submit" className="workspace-primary checkout-wide">
          {current ? "Update" : "Apply"} {scope} discount
        </button>
      </form>
      {current && (
        <form action={action(true)} className="discount-fields">
          <Reason removal />
          <button className="workspace-sign-out checkout-wide" type="submit">
            Remove {scope} discount
          </button>
        </form>
      )}
    </details>
  );
}

function Reason({ initial, removal }: { initial?: string; removal?: boolean }) {
  return (
    <label className="workspace-field checkout-wide">
      {removal ? "Reason for removal" : "Discount reason"}
      <input
        name="reason"
        autoComplete="off"
        defaultValue={initial}
        required
        minLength={3}
        maxLength={250}
      />
      <span className="catalog-muted">
        3–250 characters. Omit customer and payment details.
      </span>
    </label>
  );
}

export function Savings({ draft }: { draft: CheckoutDraft }) {
  if (!draft.hasDiscount) return null;
  const price = (value: string) => formatCatalogPrice(draft.currency, value);
  return (
    <dl className="checkout-savings">
      <div>
        <dt>Subtotal</dt>
        <dd>{price(draft.subtotal)}</dd>
      </div>
      <div>
        <dt>Item discounts</dt>
        <dd>− {price(draft.itemDiscountTotal)}</dd>
      </div>
      <div>
        <dt>Bill discount</dt>
        <dd>− {price(draft.billDiscountAmount)}</dd>
      </div>
      <div>
        <dt>Total savings</dt>
        <dd>{price(draft.totalDiscount)}</dd>
      </div>
    </dl>
  );
}
