import { ShoppingBag, CalendarPlus, CalendarDays } from "lucide-react";
import { Suspense } from "react";
import { Dashboard } from "./dashboard";
import type { Metadata } from "next";
import Link from "next/link";
import { getWorkspaceSession } from "@/features/workspace/access";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Staff workspace | Salon POS" };
export const instant = false;

export default async function Workspace({
  searchParams,
}: PageProps<"/workspace">) {
  const [session, params] = await Promise.all([
    getWorkspaceSession(),
    searchParams,
  ]);
  if (session.status === "unavailable")
    return <WorkspaceUnavailable path="/workspace" />;

  const canEditSettings = session.capabilities.includes("settings:write");
  const canManageStaff = session.capabilities.includes("staff:manage");
  const canManageCustomers = session.capabilities.includes("customers:manage");
  const canReadCatalog = session.capabilities.includes("catalog:read");
  const canReadSuppliers = session.capabilities.includes("suppliers:read");
  const canReadInventory = session.capabilities.includes("inventory:read");
  const canReadCalendar = session.capabilities.includes("appointments:read");
  const canReadOwnCalendar = session.capabilities.includes(
    "appointments:read-own",
  );
  const canCheckAvailability = session.capabilities.includes(
    "appointments:availability",
  );
  return (
    <WorkspaceShell
      section="overview"
      email={session.email}
      role={session.role}
      capabilities={session.capabilities}
    >
      <div className="workspace-heading overview-welcome">
        <div>
          <span className="workspace-kicker">Salon workspace</span>
          <h1>Overview</h1>
        </div>
        <div className="overview-actions">
          {session.capabilities.includes("appointments:create") ? (
            <Link href="/workspace/appointments/availability">
              <CalendarPlus size={17} />
              Book appointment
            </Link>
          ) : (
            (canReadCalendar || canReadOwnCalendar) && (
              <Link href="/workspace/appointments">
                <CalendarDays size={17} />
                My calendar
              </Link>
            )
          )}
          {session.capabilities.includes("checkout:draft") && (
            <Link href="/workspace/checkout">
              <ShoppingBag size={17} />
              Checkout
            </Link>
          )}
        </div>
      </div>
      {(session.capabilities.includes("finance:manage") ||
        session.capabilities.includes("commissions:own")) && (
        <Suspense fallback={<p role="status">Loading salon overview…</p>}>
          <Dashboard
            owner={session.capabilities.includes("finance:manage")}
            query={params}
          />
        </Suspense>
      )}
      {params.signOut === "unavailable" && (
        <p className="workspace-notice workspace-error" role="alert">
          Couldn’t sign out. Please try again.
        </p>
      )}
      {params.notice === "settings-access" && (
        <p className="workspace-notice" role="status">
          Only the salon owner can edit Salon Settings.
        </p>
      )}
      {params.notice === "staff-access" && (
        <p className="workspace-notice" role="status">
          Only the salon owner can manage staff profiles.
        </p>
      )}
      {params.notice === "customers-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to the customer directory.
        </p>
      )}
      {params.notice === "catalog-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to the service catalog.
        </p>
      )}
      {params.notice === "availability-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to appointment availability.
        </p>
      )}
      {params.notice === "appointments-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to that appointment view.
        </p>
      )}
      {params.notice === "suppliers-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to the supplier directory.
        </p>
      )}
      {params.notice === "inventory-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to stock receiving or stock history.
        </p>
      )}
      {params.notice === "checkout-access" && (
        <p className="workspace-notice" role="status">
          Your role does not have access to checkout.
        </p>
      )}
      <h2 className="workspace-directory-title">Quick access</h2>
      <div className="workspace-links">
        {session.capabilities.includes("checkout:draft") && (
          <Link href="/workspace/checkout" className="workspace-settings-link">
            <span>
              <strong>Checkout drafts</strong>
              <span>Save a cart with services and retail products.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {(canReadCalendar || canReadOwnCalendar) && (
          <Link
            href="/workspace/appointments"
            className="workspace-settings-link"
          >
            <span>
              <strong>
                {canReadCalendar ? "Appointment calendar" : "My appointments"}
              </strong>
              <span>
                {canReadCalendar
                  ? "View daily appointments and update their status."
                  : "View your daily appointments."}
              </span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canCheckAvailability && (
          <Link
            href="/workspace/appointments/availability"
            className="workspace-settings-link"
          >
            <span>
              <strong>Appointment availability</strong>
              <span>Find start times by service and date.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canManageCustomers && (
          <Link href="/workspace/customers" className="workspace-settings-link">
            <span>
              <strong>Customers</strong>
              <span>Find and manage customer profiles.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canManageStaff && (
          <Link href="/workspace/staff" className="workspace-settings-link">
            <span>
              <strong>Staff</strong>
              <span>View and manage staff profiles.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canReadCatalog && (
          <Link href="/workspace/catalog" className="workspace-settings-link">
            <span>
              <strong>Service catalog</strong>
              <span>Browse service categories, durations, and prices.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canReadCatalog && (
          <Link href="/workspace/retail" className="workspace-settings-link">
            <span>
              <strong>Retail catalog</strong>
              <span>Browse products, selling prices, and categories.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canReadSuppliers && (
          <Link href="/workspace/suppliers" className="workspace-settings-link">
            <span>
              <strong>Suppliers</strong>
              <span>Find supplier contact details for stock receiving.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canReadInventory && (
          <Link href="/workspace/receiving" className="workspace-settings-link">
            <span>
              <strong>Stock receiving</strong>
              <span>Enter goods receipts and review stock movements.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        {canEditSettings && (
          <Link href="/workspace/settings" className="workspace-settings-link">
            <span>
              <strong>Salon settings</strong>
              <span>Update the salon name and brand colors.</span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>
      <details className="install-guide">
        <summary>Install this workspace</summary>
        <p>
          In Chrome or Edge, open the browser menu and choose Install app or Add
          to Home screen when available. In Safari on iPhone or iPad, use Share
          and Add to Home Screen.
        </p>
        <p>
          You can also keep using this browser. Both options require a
          connection. Sign out on shared devices.
        </p>
      </details>
    </WorkspaceShell>
  );
}
