import Link from "next/link";
import type { ReactNode } from "react";
import { SalonWordmark } from "@/components/salon-wordmark";
import { signOut } from "@/features/auth/actions";
import { AuthFrame } from "@/features/auth/auth-frame";
import { roleLabels } from "@/features/auth/roles";
import "./workspace.css";

export function WorkspaceShell({
  children,
  section,
  email,
  role,
  capabilities,
}: {
  children: ReactNode;
  section: "overview" | "settings" | "staff" | "customers" | "catalog";
  email: string;
  role: string;
  capabilities: readonly string[];
}) {
  return (
    <div className="workspace-shell">
      <a href="#workspace-content" className="workspace-skip">
        Skip to content
      </a>
      <aside className="workspace-sidebar">
        <SalonWordmark
          href="/workspace"
          className="auth-wordmark workspace-brand"
        />
        <nav className="workspace-nav" aria-label="Staff workspace">
          <Link
            href="/workspace"
            aria-current={section === "overview" ? "page" : undefined}
          >
            Overview
          </Link>
          {capabilities.includes("staff:manage") && (
            <Link
              href="/workspace/staff"
              aria-current={section === "staff" ? "page" : undefined}
            >
              Staff
            </Link>
          )}
          {capabilities.includes("customers:manage") && (
            <Link
              href="/workspace/customers"
              aria-current={section === "customers" ? "page" : undefined}
            >
              Customers
            </Link>
          )}
          {capabilities.includes("catalog:read") && (
            <Link
              href="/workspace/catalog"
              aria-current={section === "catalog" ? "page" : undefined}
            >
              Service catalog
            </Link>
          )}
          {capabilities.includes("settings:write") && (
            <Link
              href="/workspace/settings"
              aria-current={section === "settings" ? "page" : undefined}
            >
              Salon settings
            </Link>
          )}
        </nav>
      </aside>
      <div className="workspace-main">
        <header className="workspace-header">
          <span className="workspace-header-label">Staff workspace</span>
          <div className="workspace-account">
            <div className="workspace-account-text">
              <strong>{email}</strong>
              <span>{roleLabels[role] ?? "Staff"}</span>
            </div>
            <form action={signOut}>
              <button type="submit" className="workspace-sign-out">
                Sign out
              </button>
            </form>
          </div>
        </header>
        <main
          id="workspace-content"
          className="workspace-content"
          tabIndex={-1}
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export function WorkspaceUnavailable({
  path,
}: {
  path:
    | "/workspace"
    | "/workspace/settings"
    | "/workspace/settings/hours"
    | "/workspace/staff"
    | `/workspace/staff/${string}`
    | "/workspace/customers"
    | `/workspace/customers/${string}`
    | "/workspace/catalog"
    | `/workspace/catalog/${string}`;
}) {
  return (
    <AuthFrame>
      <h1>Session unavailable</h1>
      <p className="auth-description">
        Your session couldn’t be verified. Please try again.
      </p>
      <form action={path} method="get" className="auth-form">
        <button type="submit" className="auth-button">
          Try again
        </button>
      </form>
    </AuthFrame>
  );
}
