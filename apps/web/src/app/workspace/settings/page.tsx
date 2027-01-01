import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getWorkspaceSession } from "@/features/workspace/access";
import { getEditableBranding } from "@/features/workspace/branding";
import { SettingsForm } from "@/features/workspace/settings-form";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Salon settings | Salon POS" };
export const instant = false;

export default async function Settings({
  searchParams,
}: PageProps<"/workspace/settings">) {
  const session = await getWorkspaceSession();
  if (session.status === "unavailable")
    return <WorkspaceUnavailable path="/workspace/settings" />;
  if (!session.capabilities.includes("settings:write"))
    redirect("/workspace?notice=settings-access");

  const [result, params] = await Promise.all([
    getEditableBranding(),
    searchParams,
  ]);
  if (result.status === "expired") redirect("/login?reason=expired");
  if (result.status === "forbidden")
    redirect("/workspace?notice=settings-access");

  return (
    <WorkspaceShell
      section="settings"
      email={session.email}
      role={session.role}
      capabilities={session.capabilities}
    >
      <div className="workspace-heading">
        <h1>Salon settings</h1>
        <Link
          href="/workspace/settings/messages"
          className="workspace-settings-link"
        >
          <span>
            <strong>Appointment messages</strong>
            <span>
              Manage simulated SMS and WhatsApp reminders and message history.
            </span>
          </span>
          <span aria-hidden="true">→</span>
        </Link>
        <p>
          Your salon name and colors appear on the landing and sign-in pages.
        </p>
        <Link
          href="/workspace/settings/tax"
          className="workspace-settings-link"
        >
          <span>
            <strong>Tax policies</strong>
            <span>Review rates, effective dates and item classifications.</span>
          </span>
          <span aria-hidden="true">→</span>
        </Link>
        <Link
          href="/workspace/settings/hours"
          className="workspace-settings-link"
        >
          <span>
            <strong>Opening hours</strong>
            <span>Set when your salon is open each week.</span>
          </span>
          <span aria-hidden="true">→</span>
        </Link>
      </div>
      {result.status === "ready" ? (
        <>
          {params.saved === "1" && (
            <p className="workspace-notice" role="status">
              Salon settings saved.
            </p>
          )}
          <SettingsForm
            key={result.branding.revision ?? "initial"}
            branding={result.branding}
          />
        </>
      ) : (
        <form
          action="/workspace/settings"
          method="get"
          className="workspace-panel workspace-editor"
        >
          <p role="alert">Salon settings are temporarily unavailable.</p>
          <button type="submit" className="workspace-primary">
            Try again
          </button>
        </form>
      )}
    </WorkspaceShell>
  );
}
