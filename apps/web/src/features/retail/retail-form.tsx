import { SaveButton, StatusField } from "@/features/catalog/catalog-form";
import { saveRetailEntry } from "./retail-actions";
import type { ProductCategory, ProductOptions, RetailProduct } from "./retail";

export function RetailCategoryForm({
  category,
  draft,
}: {
  category?: ProductCategory;
  draft?: Record<string, string>;
}) {
  return (
    <form
      className="workspace-panel workspace-editor catalog-editor"
      action={saveRetailEntry.bind(
        null,
        "categories",
        category?.id ?? null,
        category?.revision ?? null,
      )}
    >
      <div className="workspace-field">
        <label htmlFor="retail-category-name">Category name</label>
        <input
          id="retail-category-name"
          name="name"
          maxLength={100}
          defaultValue={draft?.name ?? category?.name}
          required
        />
      </div>
      <StatusField
        active={draft ? draft.status === "active" : (category?.active ?? true)}
      />
      <SaveButton label={category ? "Save category" : "Add category"} />
    </form>
  );
}

export function ProductForm({
  product,
  options,
  draft,
}: {
  product?: RetailProduct;
  options: ProductOptions;
  draft?: Record<string, string>;
}) {
  return (
    <form
      className="workspace-panel workspace-editor catalog-editor"
      action={saveRetailEntry.bind(
        null,
        "products",
        product?.id ?? null,
        product?.revision ?? null,
      )}
    >
      <div className="catalog-fields">
        <div className="workspace-field">
          <label htmlFor="retail-name">Product name</label>
          <input
            id="retail-name"
            name="name"
            maxLength={160}
            defaultValue={draft?.name ?? product?.name}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="retail-sku">SKU</label>
          <input
            id="retail-sku"
            name="sku"
            maxLength={48}
            defaultValue={draft?.sku ?? product?.sku}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="retail-barcode">
            Barcode <span>(optional)</span>
          </label>
          <input
            id="retail-barcode"
            name="barcode"
            maxLength={64}
            defaultValue={draft?.barcode ?? product?.barcode ?? ""}
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="retail-category">Category</label>
          <select
            id="retail-category"
            name="categoryId"
            defaultValue={draft?.categoryId ?? product?.categoryId ?? ""}
          >
            <option value="">No category</option>
            {options.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
                {category.active ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        </div>
        <div className="workspace-field">
          <label htmlFor="retail-unit">Selling unit</label>
          <input
            id="retail-unit"
            name="unit"
            maxLength={24}
            defaultValue={draft?.unit ?? product?.unit ?? "each"}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="retail-price">
            Selling price <span>({options.currency})</span>
          </label>
          <input
            id="retail-price"
            name="sellingPrice"
            inputMode="decimal"
            pattern={"[0-9]{1,12}(\\.[0-9]{1,2})?"}
            maxLength={15}
            defaultValue={draft?.sellingPrice ?? product?.sellingPrice}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="retail-reorder">Reorder level</label>
          <input
            id="retail-reorder"
            name="reorderLevel"
            inputMode="decimal"
            pattern={"[0-9]{1,11}(\\.[0-9]{1,3})?"}
            maxLength={15}
            defaultValue={draft?.reorderLevel ?? product?.reorderLevel ?? "0"}
            required
          />
        </div>
        <StatusField
          active={draft ? draft.status === "active" : (product?.active ?? true)}
        />
      </div>
      <SaveButton label={product ? "Save product" : "Add product"} />
    </form>
  );
}
