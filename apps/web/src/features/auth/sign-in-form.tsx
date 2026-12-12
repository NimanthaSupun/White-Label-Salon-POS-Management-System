"use client";

import { useActionState } from "react";
import { signIn } from "./actions";

export function SignInForm({ expired = false }: { expired?: boolean }) {
  const [state, action, pending] = useActionState(signIn, {}, "/login");

  return (
    <form action={action} className="auth-form" aria-busy={pending}>
      <div className="auth-field">
        <label htmlFor="staff-email">Email</label>
        <input
          id="staff-email"
          name="email"
          type="email"
          autoComplete="username"
          defaultValue={state.email}
          maxLength={254}
          required
        />
      </div>
      <div className="auth-field">
        <label htmlFor="staff-password">Password</label>
        <input
          id="staff-password"
          name="password"
          type="password"
          autoComplete="current-password"
          maxLength={1024}
          required
        />
      </div>
      {state.error && (
        <p className="auth-alert auth-error" role="alert">
          {state.error}
        </p>
      )}
      {expired && !state.error && (
        <p className="auth-alert" role="status">
          Your session has ended. Sign in again to continue.
        </p>
      )}
      <button type="submit" className="auth-button" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
