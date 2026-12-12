"use client";

import { useActionState, useState } from "react";
import Image from "next/image";
import { saveSalonSettings } from "./settings-actions";
import type { EditableBranding } from "./branding";

export function SettingsForm({ branding }: { branding: EditableBranding }) {
  const [state, action, pending] = useActionState(
    saveSalonSettings,
    {},
    "/workspace/settings",
  );
  const [draft, setDraft] = useState<
    Partial<Omit<EditableBranding, "revision">>
  >({});
  const values = { ...branding, ...state.fields, ...draft };

  return (
    <form
      action={action}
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
            <Image src="/images/brand/mark.png" width={28} height={28} alt="" />
          </span>
          <strong>{values.businessName.trim() || "Salon POS"}</strong>
        </div>
        <div className="workspace-preview-palette" aria-hidden="true">
          <span style={{ backgroundColor: values.primaryColor }} />
          <span style={{ backgroundColor: values.secondaryColor }} />
        </div>
      </section>
    </form>
  );
}
