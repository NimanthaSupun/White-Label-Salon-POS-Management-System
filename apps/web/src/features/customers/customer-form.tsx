"use client";

import { useFormStatus } from "react-dom";
import { archiveCustomer, saveCustomer } from "./customer-actions";
import type { CustomerDraft, CustomerProfile } from "./customers";

export function CustomerForm({
  profile,
  draft,
}: {
  profile?: CustomerProfile;
  draft?: CustomerDraft;
}) {
  const fields = draft ?? profile;
  return (
    <form
      action={saveCustomer.bind(
        null,
        profile?.id ?? null,
        profile?.revision ?? null,
      )}
      className="workspace-panel workspace-editor customer-editor"
    >
      <div className="workspace-field">
        <label htmlFor="customer-name">Customer name</label>
        <input
          id="customer-name"
          name="displayName"
          defaultValue={fields?.displayName}
          maxLength={160}
          required
        />
      </div>
      <div className="customer-fields">
        <div className="workspace-field">
          <label htmlFor="customer-phone">
            Phone <span>(optional)</span>
          </label>
          <input
            id="customer-phone"
            name="phone"
            type="tel"
            defaultValue={fields?.phone ?? ""}
            maxLength={32}
            autoComplete="off"
            aria-describedby="customer-phone-help"
          />
          <span id="customer-phone-help" className="customer-muted">
            Use a Sri Lankan number or include the country code.
          </span>
        </div>
        <div className="workspace-field">
          <label htmlFor="customer-email">
            Email <span>(optional)</span>
          </label>
          <input
            id="customer-email"
            name="email"
            type="email"
            defaultValue={fields?.email ?? ""}
            maxLength={254}
            autoComplete="off"
          />
        </div>
      </div>
      <CustomerButton
        label={profile ? "Save changes" : "Add customer"}
        pendingLabel="Saving…"
        className="workspace-primary"
      />
    </form>
  );
}

export function ArchiveCustomerForm({
  profile,
  initiallyOpen,
}: {
  profile: CustomerProfile;
  initiallyOpen: boolean;
}) {
  return (
    <details
      className="workspace-panel customer-editor customer-archive"
      open={initiallyOpen ? true : undefined}
    >
      <summary>Archive this customer</summary>
      <form action={archiveCustomer.bind(null, profile.id, profile.revision)}>
        <p>
          Archiving removes the profile from the active directory and keeps the
          record available.
        </p>
        <CustomerButton
          label="Archive customer"
          pendingLabel="Archiving…"
          className="workspace-sign-out"
        />
      </form>
    </details>
  );
}

function CustomerButton({
  label,
  pendingLabel,
  className,
}: {
  label: string;
  pendingLabel: string;
  className: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending}>
      {pending ? pendingLabel : label}
    </button>
  );
}
