import { WorkspaceNav } from "./workspace-nav";
import { LogOut, ChevronRight } from "lucide-react";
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
    | "profit"
    | "sales-report"
    | "expenses"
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
        <WorkspaceNav section={section} capabilities={capabilities} />
      </aside>
      <div className="workspace-main">
        <header className="workspace-header">
          <div className="workspace-header-label">
            <Link href="/workspace">Workspace</Link>
            <ChevronRight size={14} aria-hidden />
            <strong>{section.replaceAll("-", " ")}</strong>
          </div>
          <div className="workspace-account">
            <span className="account-avatar" aria-hidden>
              {email.slice(0, 1).toUpperCase()}
            </span>
            <div className="workspace-account-text">
              <strong>{email}</strong>
              <span>{roleLabels[role] ?? "Staff"}</span>
            </div>
            <form action={signOut}>
              <button
                type="submit"
                className="workspace-sign-out"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={17} aria-hidden />
                <span>Sign out</span>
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
    | "/workspace/reports/profit"
    | "/workspace/reports/sales"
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
    | "/workspace/stock/recipes"
    | "/workspace/stock/batches"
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
