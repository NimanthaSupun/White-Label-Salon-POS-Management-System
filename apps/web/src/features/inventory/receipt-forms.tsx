import type { RetailProduct } from "@/features/retail/retail";
import { SaveButton } from "@/features/catalog/catalog-form";
import { addReceiptLine, saveReceiptHeader } from "./receipt-actions";
import type { Receipt, ReceiptOptions } from "./inventory";

export function ReceiptHeaderForm({
  receipt,
  options,
  values,
  requestId,
}: {
  receipt?: Receipt;
  options: ReceiptOptions;
  values?: Record<string, string>;
  requestId?: string;
}) {
  return (
    <form
      className="workspace-panel workspace-editor catalog-editor"
      action={saveReceiptHeader.bind(
        null,
        receipt?.id ?? null,
        receipt?.revision ?? null,
      )}
    >
      {!receipt && (
        <input
          type="hidden"
          name="requestId"
          value={values?.requestId ?? requestId}
        />
      )}
      <div className="catalog-fields">
        <div className="workspace-field">
          <label htmlFor="receiving-supplier">Supplier</label>
          <select
            id="receiving-supplier"
            name="supplierId"
            defaultValue={values?.supplierId ?? receipt?.supplierId ?? ""}
            required
          >
            <option value="">Choose a supplier</option>
            {receipt &&
              !options.suppliers.some(
                (item) => item.id === receipt.supplierId,
              ) && (
                <option value={receipt.supplierId}>
                  {receipt.supplierName} (archived)
                </option>
              )}
            {options.suppliers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {item.phone ? ` · ${item.phone}` : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="workspace-field">
          <label htmlFor="receiving-date">Received date</label>
          <input
            id="receiving-date"
            type="date"
            name="receivedOn"
            max={options.today}
            defaultValue={
              values?.receivedOn ?? receipt?.receivedOn ?? options.today
            }
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="receiving-reference">
            Supplier reference <span>(optional)</span>
          </label>
          <input
            id="receiving-reference"
            name="supplierReference"
            maxLength={100}
            defaultValue={
              values?.supplierReference ?? receipt?.supplierReference ?? ""
            }
          />
        </div>
      </div>
      <SaveButton label={receipt ? "Save receipt details" : "Create draft"} />
    </form>
  );
}

export function ProductSearch({ path, q }: { path: string; q: string }) {
  return (
    <form className="catalog-search" action={path} method="get">
      <div className="workspace-field">
        <label htmlFor="inventory-search">
          Find a product by name, SKU, or barcode
        </label>
        <input
          id="inventory-search"
          name="q"
          type="search"
          defaultValue={q}
          maxLength={80}
          key={q}
        />
      </div>
      <button type="submit" className="workspace-sign-out">
        Search
      </button>
    </form>
  );
}

export function ProductChoice({
  products,
  productId,
}: {
  products: RetailProduct[];
  productId?: string;
}) {
  return (
    <div className="workspace-field">
      <label htmlFor="inventory-product">Product</label>
      <select
        id="inventory-product"
        name="productId"
        defaultValue={productId ?? ""}
        required
      >
        <option value="">Choose a product</option>
        {products.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name} · {item.sku} ({item.unit})
          </option>
        ))}
      </select>
    </div>
  );
}

export function ReceiptLineForm({
  receipt,
  products,
  requestId,
  q,
  values,
}: {
  receipt: Receipt;
  products: RetailProduct[];
  requestId: string;
  q: string;
  values?: Record<string, string>;
}) {
  return (
    <form
      action={addReceiptLine.bind(null, receipt.id, receipt.revision, q)}
      className="workspace-editor"
    >
      <input
        type="hidden"
        name="requestId"
        value={values?.requestId ?? requestId}
      />
      <div className="catalog-fields">
        <ProductChoice products={products} productId={values?.productId} />
        <div className="workspace-field">
          <label htmlFor="inventory-quantity">Quantity</label>
          <input
            id="inventory-quantity"
            name="quantity"
            inputMode="decimal"
            pattern={"[0-9]{1,11}(\\.[0-9]{1,3})?"}
            maxLength={15}
            defaultValue={values?.quantity}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="inventory-cost">
            Supplier unit cost ({receipt.currency})
          </label>
          <input
            id="inventory-cost"
            name="unitCost"
            inputMode="decimal"
            pattern={"[0-9]{1,12}(\\.[0-9]{1,2})?"}
            maxLength={15}
            defaultValue={values?.unitCost}
            required
          />
        </div>
        <div>
          <label htmlFor="lot">Batch number (optional)</label>
          <input
            id="lot"
            name="lotNumber"
            maxLength={80}
            defaultValue={values?.lotNumber}
          />
        </div>
        <div>
          <label htmlFor="expiry">Expiry date (optional)</label>
          <input
            id="expiry"
            type="date"
            name="expiresOn"
            min={receipt.receivedOn}
            defaultValue={values?.expiresOn}
          />
        </div>
      </div>
      <p className="catalog-muted">
        Enter a separate line for each batch. Stock without an expiry date is
        picked last.
      </p>
      <SaveButton label="Add line" />
    </form>
  );
}
