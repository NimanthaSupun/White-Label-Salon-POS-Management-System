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
  section:
    | "overview"
    | "finance"
    | "commissions"
    | "settings"
    | "staff"
    | "customers"
    | "catalog"
    | "retail"
    | "suppliers"
    | "receiving"
    | "stock"
    | "low-stock"
    | "checkout"
    | "appointments"
    | "availability";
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
          {capabilities.includes("checkout:draft") && (
            <Link
              href="/workspace/checkout"
              aria-current={section === "checkout" ? "page" : undefined}
            >
              Checkout
            </Link>
          )}
          {(capabilities.includes("appointments:read") ||
            capabilities.includes("appointments:read-own")) && (
            <Link
              href="/workspace/appointments"
              aria-current={section === "appointments" ? "page" : undefined}
            >
              {capabilities.includes("appointments:read")
                ? "Calendar"
                : "My appointments"}
            </Link>
          )}
          {capabilities.includes("appointments:availability") && (
            <Link
              href="/workspace/appointments/availability"
              aria-current={section === "availability" ? "page" : undefined}
            >
              Availability
            </Link>
          )}
          {capabilities.includes("finance:manage") && (
            <Link
              href="/workspace/finance"
              aria-current={section === "finance" ? "page" : undefined}
            >
              Finance
            </Link>
          )}
          {(capabilities.includes("commissions:manage") ||
            capabilities.includes("commissions:own")) && (
            <Link
              href="/workspace/commissions"
              aria-current={section === "commissions" ? "page" : undefined}
            >
              {capabilities.includes("commissions:manage")
                ? "Commissions"
                : "My earnings"}
            </Link>
          )}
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
          {capabilities.includes("catalog:read") && (
            <Link
              href="/workspace/retail"
              aria-current={section === "retail" ? "page" : undefined}
            >
              Retail catalog
            </Link>
          )}
          {capabilities.includes("suppliers:read") && (
            <Link
              href="/workspace/suppliers"
              aria-current={section === "suppliers" ? "page" : undefined}
            >
              Suppliers
            </Link>
          )}
          {capabilities.includes("inventory:read") && (
            <Link
              href="/workspace/receiving"
              aria-current={section === "receiving" ? "page" : undefined}
            >
              Stock receiving
            </Link>
          )}
          {capabilities.includes("inventory:read") && (
            <Link
              href="/workspace/stock"
              aria-current={
                section === "stock"
                  ? "page"
                  : section === "low-stock"
                    ? "location"
                    : undefined
              }
            >
              Stock history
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
    | "/workspace/finance"
    | "/workspace/commissions"
    | "/workspace/settings/hours"
    | "/workspace/settings/tax"
    | "/workspace/appointments"
    | `/workspace/appointments/${string}`
    | "/workspace/staff"
    | `/workspace/staff/${string}`
    | "/workspace/customers"
    | `/workspace/customers/${string}`
    | "/workspace/catalog"
    | `/workspace/catalog/${string}`
    | "/workspace/retail"
    | `/workspace/retail/${string}`
    | "/workspace/suppliers"
    | `/workspace/suppliers/${string}`
    | "/workspace/receiving"
    | `/workspace/receiving/${string}`
    | "/workspace/stock"
    | "/workspace/stock/valuation"
    | "/workspace/stock/low-stock"
    | "/workspace/checkout"
    | `/workspace/checkout/${string}`;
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
