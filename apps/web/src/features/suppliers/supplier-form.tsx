import { SaveButton } from "@/features/catalog/catalog-form";
import { saveSupplier } from "./supplier-actions";
import type { SupplierFields, SupplierProfile } from "./suppliers";

export function SupplierForm({
  profile,
  requestId,
  draft,
}: {
  profile?: SupplierProfile;
  requestId?: string;
  draft?: SupplierFields;
}) {
  const fields = { ...profile, ...draft };
  return (
    <form
      action={saveSupplier.bind(
        null,
        profile?.id ?? null,
        profile?.revision ?? null,
      )}
      className="workspace-panel workspace-editor catalog-editor"
    >
      {!profile && <input type="hidden" name="requestId" value={requestId} />}
      <div className="catalog-fields">
        <div className="workspace-field supplier-wide-field">
          <label htmlFor="supplier-name">Supplier name</label>
          <input
            id="supplier-name"
            name="name"
            maxLength={160}
            defaultValue={fields.name}
            required
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="supplier-phone">
            Phone <span>(optional)</span>
          </label>
          <input
            id="supplier-phone"
            name="phone"
            type="tel"
            autoComplete="off"
            maxLength={32}
            defaultValue={fields.phone ?? ""}
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="supplier-email">
            Email <span>(optional)</span>
          </label>
          <input
            id="supplier-email"
            name="email"
            type="email"
            autoComplete="off"
            maxLength={254}
            defaultValue={fields.email ?? ""}
          />
        </div>
        <div className="workspace-field supplier-wide-field supplier-address">
          <label htmlFor="supplier-address">
            Address <span>(optional)</span>
          </label>
          <textarea
            id="supplier-address"
            name="address"
            rows={3}
            maxLength={500}
            defaultValue={fields.address ?? ""}
          />
        </div>
      </div>
      <SaveButton label={profile ? "Save supplier" : "Add supplier"} />
    </form>
  );
}
