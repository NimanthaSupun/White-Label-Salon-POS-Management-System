"use client";

import { useActionState, useState } from "react";
import { archiveStaff, saveStaff } from "./staff-actions";
import {
  staffPath,
  type StaffFields,
  type StaffFormState,
  type StaffProfile,
} from "./staff";

export function StaffForm({ profile }: { profile?: StaffProfile }) {
  const id = profile?.id ?? null;
  const [state, action, pending] = useActionState(
    saveStaff.bind(null, id, profile?.revision ?? null),
    {},
    id ? `${staffPath}/${id}` : `${staffPath}/new`,
  );
  const [draft, setDraft] = useState<Partial<StaffFields>>({});
  const fields = { ...profile, ...state.fields, ...draft };

  return (
    <form
      action={action}
      className="workspace-panel workspace-editor staff-editor"
      aria-busy={pending}
    >
      <div className="staff-fields">
        <div className="workspace-field">
          <label htmlFor="display-name">Display name</label>
          <input
            id="display-name"
            name="displayName"
            required
            maxLength={160}
            value={fields.displayName ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, displayName: event.target.value })
            }
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="employee-code">Employee code</label>
          <input
            id="employee-code"
            name="employeeCode"
            required
            maxLength={40}
            value={fields.employeeCode ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, employeeCode: event.target.value })
            }
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="phone">
            Phone <span>(optional)</span>
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="off"
            maxLength={32}
            value={fields.phone ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, phone: event.target.value })
            }
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="hire-date">
            Hire date <span>(optional)</span>
          </label>
          <input
            id="hire-date"
            name="hiredOn"
            type="date"
            min="0001-01-01"
            max="9999-12-31"
            value={fields.hiredOn ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, hiredOn: event.target.value })
            }
          />
        </div>
      </div>
      <label className="staff-check">
        <input
          type="checkbox"
          name="canTakeBookings"
          checked={fields.canTakeBookings ?? false}
          onChange={(event) =>
            setDraft({ ...draft, canTakeBookings: event.target.checked })
          }
        />
        Can take bookings
      </label>
      {state.error && (
        <p className="workspace-notice workspace-error" role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" className="workspace-primary" disabled={pending}>
        {pending ? "Saving…" : profile ? "Save changes" : "Add staff profile"}
      </button>
    </form>
  );
}

export function ArchiveStaffForm({ profile }: { profile: StaffProfile }) {
  const [state, action, pending] = useActionState<StaffFormState>(
    archiveStaff.bind(null, profile.id, profile.revision),
    {},
    `${staffPath}/${profile.id}`,
  );

  return (
    <details
      className="workspace-panel staff-archive"
      open={state.error ? true : undefined}
    >
      <summary>Archive this profile</summary>
      <form action={action} aria-busy={pending}>
        <p>
          Archiving removes this profile from the active directory and keeps its
          history.
        </p>
        {profile.account?.enabled && (
          <p>
            The linked account can still sign in after you archive the profile.
          </p>
        )}
        {state.error && (
          <p className="workspace-notice workspace-error" role="alert">
            {state.error}
          </p>
        )}
        <button type="submit" className="workspace-sign-out" disabled={pending}>
          {pending ? "Archiving…" : "Archive profile"}
        </button>
      </form>
    </details>
  );
}
