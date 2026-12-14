import { SaveButton } from "@/features/catalog/catalog-form";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import { saveCheckoutLine } from "./checkout-actions";
import type {
  CartItem,
  CheckoutDraft,
  CheckoutLine,
  CheckoutStaff,
  ItemKind,
} from "./checkout";

export function CartLineForm({
  draft,
  kind,
  q,
  staff,
  items = [],
  line,
  requestId,
  values,
}: {
  draft: CheckoutDraft;
  kind: ItemKind;
  q: string;
  staff: CheckoutStaff[];
  items?: CartItem[];
  line?: CheckoutLine;
  requestId?: string;
  values?: Record<string, string>;
}) {
  const prefix = line?.id ?? "cart-new";
  const service = (line?.kind ?? kind) === "service";
  const linked = line?.fromAppointment;
  const variable = line
    ? line.variablePrice
    : service && items.some((item) => item.variable);
  return (
    <form
      action={saveCheckoutLine.bind(
        null,
        draft.id,
        draft.revision,
        kind,
        q,
        line?.id ?? null,
      )}
      className="workspace-editor checkout-form"
    >
      {!line && (
        <input
          type="hidden"
          name="requestId"
          value={values?.requestId ?? requestId}
        />
      )}
      <div className="catalog-fields">
        {!line && (
          <div className="workspace-field checkout-wide">
            <label htmlFor={`${prefix}-item`}>
              {service ? "Service" : "Retail product"}
            </label>
            <select
              id={`${prefix}-item`}
              name="itemId"
              defaultValue={values?.itemId ?? ""}
              required
            >
              <option value="">Choose an item</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.code} ·{" "}
                  {item.variable
                    ? "Variable price"
                    : formatCatalogPrice(draft.currency, item.price)}
                </option>
              ))}
            </select>
          </div>
        )}
        {linked ? (
          <>
            <input type="hidden" name="quantity" value={line.quantity} />
            <input type="hidden" name="staffId" value={line.staffId ?? ""} />
          </>
        ) : (
          <>
            <div className="workspace-field">
              <label htmlFor={`${prefix}-qty`}>Quantity</label>
              <input
                id={`${prefix}-qty`}
                name="quantity"
                inputMode={service ? "numeric" : "decimal"}
                pattern={service ? "[0-9]{1,3}" : "[0-9]{1,3}(\\.[0-9]{1,3})?"}
                maxLength={7}
                defaultValue={values?.quantity ?? line?.quantity ?? "1"}
                required
              />
            </div>
            <div className="workspace-field">
              <label htmlFor={`${prefix}-staff`}>
                {service ? "Service staff" : "Retail seller (optional)"}
              </label>
              <select
                id={`${prefix}-staff`}
                name="staffId"
                defaultValue={values?.staffId ?? line?.staffId ?? ""}
                required={service}
              >
                <option value="">
                  {service ? "Choose staff" : "No seller"}
                </option>
                {line?.staffId &&
                  !staff.some((person) => person.id === line.staffId) && (
                    <option value={line.staffId}>
                      {line.staffName} (archived)
                    </option>
                  )}
                {staff.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.displayName} · {person.employeeCode}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        {variable ? (
          <div className="workspace-field checkout-wide">
            <label htmlFor={`${prefix}-price`}>
              {line ? "Unit price" : "Price for variable services"} (
              {draft.currency})
            </label>
            <input
              id={`${prefix}-price`}
              name="unitPrice"
              inputMode="decimal"
              maxLength={15}
              pattern={"[0-9]{1,12}(\\.[0-9]{1,2})?"}
              defaultValue={values?.unitPrice ?? line?.unitPrice ?? ""}
            />
          </div>
        ) : (
          <input type="hidden" name="unitPrice" value="" />
        )}
      </div>
      <SaveButton label={line ? "Save line" : "Add to cart"} />
    </form>
  );
}
