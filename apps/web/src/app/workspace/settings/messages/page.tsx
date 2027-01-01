import Link from "next/link";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";
import { time } from "../../finance/controls";
import "../../finance/finance.css";
export const instant = false;
const path = "/workspace/settings/messages";
const names = {
  CONFIRMATION: "Confirmation",
  REMINDER: "Two-hour reminder",
  RESCHEDULED: "Schedule change",
  CANCELLED: "Cancellation",
};
type Settings = {
  enabled: boolean;
  revision: number;
  templates: Record<string, string>;
  history: {
    id: string;
    appointmentId: string;
    channel: string;
    kind: keyof typeof names;
    status: string;
    due: string;
    attempts: number;
    processedAt: string | null;
    preview: string | null;
  }[];
};
async function access() {
  const req = await readSessionRequest(),
    session = await getStaffSession(req);
  if (session.status !== "ready") redirect("/login");
  if (!session.capabilities.includes("settings:write")) redirect("/workspace");
  return { req, session };
}
async function save(revision: number, form: FormData) {
  "use server";
  const { req, session } = await access();
  const response = await sessionApiRequest("admin/messages", req, {
    method: "POST",
    csrfToken: session.csrfToken,
    body: JSON.stringify({
      revision,
      enabled: form.has("enabled"),
      confirmed: form.has("confirmed"),
      templates: Object.fromEntries(
        Object.keys(names).map((k) => [k, form.get(k)]),
      ),
    }),
  });
  redirect(path + "?result=" + (response?.ok ? "saved" : "check"));
}
export default async function Messages({
  searchParams,
}: PageProps<"/workspace/settings/messages">) {
  const { req, session } = await access(),
    query = await searchParams;
  const response = await sessionApiRequest("admin/messages", req);
  if (!response?.ok) return <WorkspaceUnavailable path="/workspace/settings" />;
  const data = (await response.json()) as Settings;
  return (
    <WorkspaceShell section="settings" {...session}>
      <Link className="staff-link" href="/workspace/settings">
        ← Salon settings
      </Link>
      <div className="workspace-heading">
        <div>
          <h1>Appointment messages</h1>
          <p>
            Simulation {data.enabled ? "on" : "off"} · No messages leave this
            application.
          </p>
        </div>
      </div>
      <div className="workspace-editor finance">
        {query.result && (
          <p className="workspace-notice" role="status">
            {query.result === "saved"
              ? "Message settings saved."
              : "Check both placeholders in each template and review the latest settings."}
          </p>
        )}
        <form
          className="workspace-panel workspace-editor"
          key={data.revision}
          action={save.bind(null, data.revision)}
        >
          <label className="care-consent">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={data.enabled}
            />{" "}
            Enable simulated SMS and WhatsApp
          </label>
          <p>
            Record consent on the customer profile before booking. Appointments
            made within two hours of the start receive only the confirmation.
            Disabling simulation clears pending messages.
          </p>
          <h2>Message templates</h2>
          <p>
            Include {"{salon}"} and {"{when}"} in each message. Changes apply to
            pending messages. Keep customer details out of templates.
          </p>
          {Object.entries(names).map(([key, name]) => (
            <label key={key} className="workspace-field">
              {name}
              <input
                name={key}
                required
                maxLength={240}
                defaultValue={data.templates[key]}
              />
            </label>
          ))}
          <label className="care-consent">
            <input name="confirmed" type="checkbox" required /> Apply these
            settings to the salon.
          </label>
          <button className="workspace-primary">Save message settings</button>
        </form>
        <section className="workspace-panel workspace-editor">
          <div className="fin-row">
            <h2>Recent messages</h2>
            <a href={path}>Refresh history</a>
          </div>
          <p>Latest 50 entries · Colombo time</p>
          {!data.history.length && <p>No messages queued yet.</p>}
          {data.history.map((m) => (
            <article className="workspace-panel workspace-editor" key={m.id}>
              <strong>
                {names[m.kind]} · {m.channel} · {m.status}
              </strong>
              <p>
                Due {time(m.due)} · {m.attempts} attempts
              </p>
              {m.preview && <p>{m.preview}</p>}
              <Link href={"/workspace/appointments/" + m.appointmentId}>
                View appointment
              </Link>
            </article>
          ))}
        </section>
      </div>
    </WorkspaceShell>
  );
}
