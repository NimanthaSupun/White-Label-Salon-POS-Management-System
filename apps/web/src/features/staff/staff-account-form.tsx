"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { roleLabels, staffAccountRoles } from "@/features/auth/roles";
import {
  createStaffAccount,
  resetStaffPassword,
  setStaffAccountAccess,
} from "./staff-account-actions";
import { staffPath } from "./staff";

export function StaffAccountForm({
  id,
  revision,
}: {
  id: string;
  revision: string;
}) {
  const [state, action, pending] = useActionState(
    createStaffAccount.bind(null, id, revision),
    {},
    `${staffPath}/${id}`,
  );
  const [email, setEmail] = useState<string>();

  return (
    <form action={action} className="workspace-editor" aria-busy={pending}>
      <p className="staff-account-help">
        Have the staff member choose and enter a unique password for this
        account.
      </p>
      <div className="staff-fields">
        <div className="workspace-field">
          <label htmlFor="staff-account-email">Sign-in email</label>
          <input
            id="staff-account-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={254}
            value={email ?? state.email ?? ""}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div className="workspace-field">
          <label htmlFor="staff-account-role">Role</label>
          <select
            key={state.role ?? ""}
            id="staff-account-role"
            name="role"
            defaultValue={state.role ?? ""}
            required
          >
            <option value="">Choose a role</option>
            {staffAccountRoles.map((role) => (
              <option key={role} value={role}>
                {roleLabels[role]}
              </option>
            ))}
          </select>
        </div>
        <StaffPasswordFields scope="staff-account" label="Password" />
      </div>
      {state.error && (
        <p className="workspace-notice workspace-error" role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" className="workspace-primary" disabled={pending}>
        {pending ? "Creating account…" : "Create sign-in account"}
      </button>
    </form>
  );
}

function StaffPasswordFields({
  scope,
  label,
}: {
  scope: string;
  label: string;
}) {
  const passwordId = `${scope}-password`;
  const confirmationId = `${scope}-confirm-password`;
  const hintId = `${scope}-password-rules`;
  return (
    <>
      <div className="workspace-field">
        <label htmlFor={passwordId}>{label}</label>
        <input
          id={passwordId}
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={15}
          maxLength={1024}
          required
          aria-describedby={hintId}
        />
        <span id={hintId} className="staff-account-help">
          At least 15 characters.
        </span>
      </div>
      <div className="workspace-field">
        <label htmlFor={confirmationId}>Confirm password</label>
        <input
          id={confirmationId}
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={15}
          maxLength={1024}
          required
        />
      </div>
    </>
  );
}

export function StaffPasswordResetForm({
  id,
  revision,
  error,
}: {
  id: string;
  revision: string;
  error?: string;
}) {
  return (
    <details
      className="staff-archive staff-account-access"
      open={error ? true : undefined}
    >
      <summary>Reset password</summary>
      <form action={resetStaffPassword.bind(null, id, revision)}>
        <p>
          Have the staff member enter their new password. This signs them out on
          all devices.
        </p>
        <div className="staff-fields staff-reset-fields">
          <StaffPasswordFields scope="staff-reset" label="New password" />
        </div>
        {error && (
          <p className="workspace-notice workspace-error" role="alert">
            {error}
          </p>
        )}
        <ResetPasswordButton />
      </form>
    </details>
  );
}

function ResetPasswordButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="workspace-primary" disabled={pending}>
      {pending ? "Resetting…" : "Save new password"}
    </button>
  );
}

export function StaffAccountAccessForm({
  id,
  revision,
  enabled,
}: {
  id: string;
  revision: string;
  enabled: boolean;
}) {
  const [state, action, pending] = useActionState<{ error?: string }>(
    setStaffAccountAccess.bind(null, id, revision, !enabled),
    {},
    `${staffPath}/${id}`,
  );

  return (
    <details
      className="staff-archive staff-account-access"
      open={state.error ? true : undefined}
    >
      <summary>{enabled ? "Suspend sign-in" : "Reactivate sign-in"}</summary>
      <form action={action} aria-busy={pending}>
        <p>
          {enabled
            ? "This signs the staff member out on all devices and blocks new sign-ins."
            : "The staff member can sign in again with their existing password."}
        </p>
        {state.error && (
          <p className="workspace-notice workspace-error" role="alert">
            {state.error}
          </p>
        )}
        <button
          type="submit"
          className={enabled ? "workspace-sign-out" : "workspace-primary"}
          disabled={pending}
        >
          {pending
            ? "Saving…"
            : enabled
              ? "Suspend account"
              : "Reactivate account"}
        </button>
      </form>
    </details>
  );
}
