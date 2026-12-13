import type { Metadata } from "next";
import Link from "next/link";
import { readWorkspaceState } from "@/features/workspace/browser-state";
import {
  openingHoursAccess,
  readOpeningHours,
} from "@/features/workspace/opening-hours-access";
import { OpeningHoursForm } from "@/features/workspace/opening-hours-form";
import {
  openingHoursDraft,
  openingHoursPath,
  openingWeekdays,
  type OpeningHoursDay,
} from "@/features/workspace/opening-hours";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";
import "./opening-hours.css";

export const metadata: Metadata = { title: "Opening hours | Salon POS" };
export const instant = false;

export default async function SalonOpeningHours({
  searchParams,
}: PageProps<"/workspace/settings/hours">) {
  const [access, query] = await Promise.all([
    openingHoursAccess(),
    searchParams,
  ]);
  if (!access) return <WorkspaceUnavailable path={openingHoursPath} />;
  const hours = await readOpeningHours(access.request);
  const draft =
    query.error === "fields" || query.error === "save"
      ? await readWorkspaceState<OpeningHoursDay[]>(
          openingHoursDraft,
          access.session.csrfToken,
        )
      : null;
  const invalidDay =
    typeof query.day === "string" && /^[1-7]$/.test(query.day)
      ? Number(query.day)
      : undefined;
  const messages: Readonly<Record<string, string>> = {
    session: "Couldn’t verify your session. Please try again.",
    fields: `${invalidDay ? `${openingWeekdays[invalidDay - 1]}: ` : ""}Set both times and close after opening, or clear both times for a closed day.`,
    stale:
      "Someone saved new opening hours while you were editing. Review the updated times and try again.",
    save: "Couldn’t confirm the save. Review the opening hours before trying again.",
  };
  const error =
    typeof query.error === "string" && Object.hasOwn(messages, query.error)
      ? messages[query.error]
      : undefined;

  return (
    <WorkspaceShell section="settings" {...access.session}>
      <Link href="/workspace/settings" className="opening-back">
        ← Salon settings
      </Link>
      <div className="workspace-heading">
        <h1>Opening hours</h1>
        {hours && (
          <p>
            Times are in {hours.timezone}. Leave both times blank for a closed
            day. Use 00:00 as the closing time for midnight.
          </p>
        )}
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {hours ? (
        <>
          {query.saved === "1" && (
            <p className="workspace-notice" role="status">
              Opening hours saved.
            </p>
          )}
          {hours.revision === null && (
            <p className="workspace-notice">
              Weekly opening hours haven’t been set yet.
            </p>
          )}
          <OpeningHoursForm
            key={hours.revision ?? "initial"}
            days={draft ?? hours.days}
            revision={hours.revision}
            invalidDay={invalidDay}
          />
        </>
      ) : (
        <div className="workspace-panel workspace-editor">
          <p role="alert">Salon opening hours are temporarily unavailable.</p>
          <Link href={openingHoursPath} className="workspace-primary">
            Try again
          </Link>
        </div>
      )}
    </WorkspaceShell>
  );
}
