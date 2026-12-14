"use client";

import { useFormStatus } from "react-dom";
import { saveCatalogEntry } from "./catalog-actions";
import type { CatalogService, Category, ServiceOptions } from "./catalog";

export function StatusField({ active }: { active: boolean }) {
  return (
    <div className="workspace-field">
      <label htmlFor="catalog-status">Status</label>
      <select
        id="catalog-status"
        name="status"
        defaultValue={active ? "active" : "inactive"}
      >
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
      </select>
    </div>
  );
}

export function SaveButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="workspace-primary" disabled={pending}>
      {pending ? "Saving…" : label}
    </button>
  );
}

export function CategoryForm({ category }: { category?: Category }) {
  return (
    <form
      className="workspace-panel workspace-editor catalog-editor"
      action={saveCatalogEntry.bind(
        null,
        "categories",
        category?.id ?? null,
        category?.revision ?? null,
      )}
    >
      <div className="workspace-field">
        <label htmlFor="catalog-name">Category name</label>
        <input
          id="catalog-name"
          name="name"
          maxLength={100}
          defaultValue={category?.name}
          required
        />
      </div>
      <div className="catalog-fields">
        <div className="workspace-field">
          <label htmlFor="catalog-sort">Sort order</label>
          <input
            id="catalog-sort"
            name="sortOrder"
            type="number"
            min={0}
            max={2_147_483_647}
            step={1}
            defaultValue={category?.sortOrder ?? 0}
            required
          />
        </div>
        <StatusField active={category?.active ?? true} />
      </div>
      <SaveButton label={category ? "Save category" : "Add category"} />
    </form>
  );
}

export function ServiceForm({
  service,
  options,
}: {
  service?: CatalogService;
  options: ServiceOptions;
}) {
  return (
    <form
      className="workspace-panel workspace-editor catalog-editor"
      action={saveCatalogEntry.bind(
        null,
        "services",
        service?.id ?? null,
        service?.revision ?? null,
      )}
    >
      <div className="catalog-fields">
        <div className="workspace-field">
          <label htmlFor="catalog-name">Service name</label>
          <input
            id="catalog-name"
            name="name"
            maxLength={160}
            defaultValue={service?.name}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="catalog-code">Service code</label>
          <input
            id="catalog-code"
            name="code"
            maxLength={40}
            defaultValue={service?.code}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="catalog-category">Category</label>
          <select
            id="catalog-category"
            name="categoryId"
            defaultValue={service?.categoryId ?? ""}
            required
          >
            <option value="">Choose a category</option>
            {options.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
                {category.active ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        </div>
        <div className="workspace-field">
          <label htmlFor="catalog-duration">Duration in minutes</label>
          <input
            id="catalog-duration"
            name="durationMinutes"
            type="number"
            min={1}
            max={2_147_483_647}
            step={1}
            defaultValue={service?.durationMinutes}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="catalog-price-mode">Pricing mode</label>
          <select
            id="catalog-price-mode"
            name="priceMode"
            defaultValue={service?.priceMode ?? "FIXED"}
          >
            <option value="FIXED">Fixed price</option>
            <option value="VARIABLE">Variable price</option>
          </select>
        </div>
        <div className="workspace-field">
          <label htmlFor="catalog-price">
            Base price <span>({options.currency})</span>
          </label>
          <input
            id="catalog-price"
            name="basePrice"
            inputMode="decimal"
            pattern="[0-9]{1,12}(\.[0-9]{1,2})?"
            maxLength={15}
            defaultValue={service?.basePrice}
            aria-describedby="catalog-price-help"
            required
          />
          <span id="catalog-price-help" className="catalog-muted">
            Enter a reference amount for variable pricing.
          </span>
        </div>
        <StatusField active={service?.active ?? true} />
      </div>
      <SaveButton label={service ? "Save service" : "Add service"} />
    </form>
  );
}
