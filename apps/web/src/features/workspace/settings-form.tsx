"use client";

import { useActionState, useState, useEffect } from "react";
import Image from "next/image";
import { saveSalonSettings } from "./settings-actions";
import type { EditableBranding } from "./branding";

function useImageChoice(saved: string | null) {
  const [choice, setChoice] = useState<string | null>();
  useEffect(
    () => () => {
      if (choice) URL.revokeObjectURL(choice);
    },
    [choice],
  );
  return { preview: choice === undefined ? saved : choice, saved, setChoice };
}

function ImageField({
  kind,
  choice,
}: {
  kind: "logo" | "favicon";
  choice: ReturnType<typeof useImageChoice>;
}) {
  const logo = kind === "logo";
  return (
    <div className="workspace-field">
      <label htmlFor={kind}>
        {logo ? "Salon logo" : "Browser icon (favicon)"}
      </label>
      <input
        type="file"
        name={kind}
        id={kind}
        accept="image/png,image/jpeg,image/webp"
        disabled={choice.preview === null && !!choice.saved}
        aria-describedby="image-guidance"
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          const invalid =
            file &&
            (file.size > 400 * 1024 ||
              !["image/png", "image/jpeg", "image/webp"].includes(file.type));
          input.setCustomValidity(
            invalid ? "Choose a PNG, JPEG or WebP up to 400 KB." : "",
          );
          if (invalid) input.reportValidity();
          choice.setChoice(
            file && !invalid ? URL.createObjectURL(file) : undefined,
          );
        }}
      />
      {choice.saved && (
        <label className="branding-remove">
          <input
            type="checkbox"
            name={logo ? "removeLogo" : "removeFavicon"}
            value="yes"
            checked={choice.preview === null}
            onChange={(event) => {
              const input = event.currentTarget.form?.elements.namedItem(kind);
              if (input instanceof HTMLInputElement) {
                input.value = "";
                input.setCustomValidity("");
              }
              choice.setChoice(event.target.checked ? null : undefined);
            }}
          />
          {logo ? "Remove logo" : "Remove browser icon"}
        </label>
      )}
    </div>
  );
}

export function SettingsForm({ branding }: { branding: EditableBranding }) {
  const [state, action, pending] = useActionState(
    saveSalonSettings,
    {},
    "/workspace/settings",
  );
  const [draft, setDraft] = useState<
    Partial<Omit<EditableBranding, "revision">>
  >({});
  const logo = useImageChoice(branding.logoUrl);
  const favicon = useImageChoice(branding.faviconUrl);
  const values = { ...branding, ...state.fields, ...draft };

  return (
    <form
      action={action}
      onReset={() => {
        logo.setChoice(undefined);
        favicon.setChoice(undefined);
      }}
      className="workspace-branding-form"
      aria-busy={pending}
    >
      <input type="hidden" name="revision" value={branding.revision ?? ""} />
      <div className="workspace-panel workspace-editor">
        <div className="workspace-field">
          <label htmlFor="business-name">Salon name</label>
          <input
            id="business-name"
            name="businessName"
            value={values.businessName}
            maxLength={200}
            required
            onChange={(event) =>
              setDraft({ ...draft, businessName: event.target.value })
            }
          />
        </div>
        <div className="workspace-color-fields">
          <div className="workspace-field">
            <label htmlFor="primary-color">Primary color</label>
            <div className="workspace-color-input">
              <input
                id="primary-color"
                name="primaryColor"
                type="color"
                value={values.primaryColor}
                onChange={(event) =>
                  setDraft({ ...draft, primaryColor: event.target.value })
                }
              />
              <span>{values.primaryColor.toUpperCase()}</span>
            </div>
          </div>
          <div className="workspace-field">
            <label htmlFor="secondary-color">Secondary color</label>
            <div className="workspace-color-input">
              <input
                id="secondary-color"
                name="secondaryColor"
                type="color"
                value={values.secondaryColor}
                onChange={(event) =>
                  setDraft({ ...draft, secondaryColor: event.target.value })
                }
              />
              <span>{values.secondaryColor.toUpperCase()}</span>
            </div>
          </div>
        </div>
        <fieldset className="branding-images">
          <legend>Salon images</legend>
          <p id="image-guidance">
            Use a still PNG, JPEG or WebP up to 400 KB and 4096 pixels per side.
            A square icon works best. Saved images are public.
          </p>
          <ImageField kind="logo" choice={logo} />
          <ImageField kind="favicon" choice={favicon} />
        </fieldset>
        <h2>Receipt details</h2>
        <p>
          These optional details appear on new receipts and reprints. Clear a
          field to remove it.
        </p>
        <div className="workspace-field">
          <label htmlFor="receipt-address">Salon address</label>
          <textarea
            id="receipt-address"
            name="address"
            rows={3}
            maxLength={500}
            value={values.address ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, address: event.target.value })
            }
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="receipt-phone">Salon phone</label>
          <input
            id="receipt-phone"
            name="phone"
            type="tel"
            maxLength={32}
            value={values.phone ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, phone: event.target.value })
            }
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="receipt-registration">
            Business registration number
          </label>
          <input
            id="receipt-registration"
            name="brNumber"
            maxLength={100}
            value={values.brNumber ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, brNumber: event.target.value })
            }
          />
        </div>
        {state.error && (
          <p className="workspace-notice workspace-error" role="alert">
            {state.error}
          </p>
        )}
        <button type="submit" className="workspace-primary" disabled={pending}>
          {pending ? "Saving…" : "Save settings"}
        </button>
      </div>
      <section
        className="workspace-panel workspace-preview"
        aria-labelledby="brand-preview"
      >
        <h2 id="brand-preview">Brand preview</h2>
        <div className="workspace-preview-identity">
          <span
            className="workspace-preview-mark"
            style={{
              borderColor: values.primaryColor,
              boxShadow: `inset 0 0 0 2px ${values.secondaryColor}`,
            }}
          >
            <Image
              src={logo.preview ?? "/images/brand/mark.png"}
              unoptimized
              style={{ objectFit: "contain" }}
              width={28}
              height={28}
              alt=""
            />
          </span>
          <strong>{values.businessName.trim() || "Salon POS"}</strong>
        </div>
        <div className="branding-tab">
          <Image
            src={favicon.preview ?? "/default-icon.ico"}
            unoptimized
            width={20}
            height={20}
            alt="Browser icon preview"
          />{" "}
          Browser tab
        </div>
        <div className="workspace-preview-palette" aria-hidden="true">
          <span style={{ backgroundColor: values.primaryColor }} />
          <span style={{ backgroundColor: values.secondaryColor }} />
        </div>
        <div className="workspace-receipt-preview">
          <h2>Receipt header</h2>
          {logo.preview && (
            <Image
              src={logo.preview}
              unoptimized
              width={114}
              height={64}
              style={{ objectFit: "contain" }}
              alt="Receipt logo preview"
            />
          )}
          <strong>{values.businessName.trim() || "Salon POS"}</strong>
          {values.address?.trim() && <p>{values.address.trim()}</p>}
          {values.phone?.trim() && <p>{values.phone.trim()}</p>}
          {values.brNumber?.trim() && (
            <p>Business reg. {values.brNumber.trim()}</p>
          )}
        </div>
      </section>
    </form>
  );
}
