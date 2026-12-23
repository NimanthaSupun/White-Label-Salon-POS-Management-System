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
import "./tax.css";

export const instant = false;
export const metadata = { title: "Tax policies | Salon POS" };
const path = "/workspace/settings/tax";
type Policy = {
  id: string;
  mode: string;
  rate: string;
  effectiveAt: string;
  classifications: Record<string, string>;
};
type Settings = {
  enabled: boolean;
  activeId: string | null;
  items: { key: string; label: string; active: boolean }[];
  policies: Policy[];
};
async function access() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "unavailable") return null;
  if (session.status !== "ready") redirect("/login");
  if (!session.capabilities.includes("settings:write"))
    redirect("/workspace?notice=settings-access");
  return { request, session };
}
async function publish(version: number, form: FormData) {
  "use server";
  const owner = await access();
  if (!owner) redirect(path + "?error=save");
  const classifications = Object.fromEntries(
    [...form].filter(([k, v]) => /^(product|service):/.test(k) && v),
  );
  const response = await sessionApiRequest(
    "admin/tax-policies",
    owner.request,
    {
      method: "POST",
      csrfToken: owner.session.csrfToken,
      body: JSON.stringify({
        mode: form.get("mode"),
        rate: form.get("rate"),
        effectiveDate: form.get("effectiveDate"),
        classifications,
        version,
      }),
    },
  );
  redirect(
    path +
      (response?.ok
        ? "?saved=1"
        : response?.status === 409
          ? "?error=conflict"
          : response?.status === 400
            ? "?error=fields"
            : "?error=save"),
  );
}
export default async function TaxSettings({
  searchParams,
}: PageProps<"/workspace/settings/tax">) {
  const owner = await access();
  if (!owner) return <WorkspaceUnavailable path={path} />;
  const response = await sessionApiRequest("admin/tax-policies", owner.request);
  if (!response?.ok) return <WorkspaceUnavailable path={path} />;
  const data = (await response.json()) as Settings;
  const active = data.policies.find((p) => p.id === data.activeId);
  const today = new Date(new Date().getTime() + 330 * 60000)
    .toISOString()
    .slice(0, 10);
  const query = await searchParams;
  return (
    <WorkspaceShell section="settings" {...owner.session}>
      <Link className="catalog-link" href="/workspace/settings">
        ← Salon settings
      </Link>
      <div className="workspace-heading">
        <h1>Tax policies</h1>
        <p>
          Current mode · {active?.mode ?? "NONE"} · {active?.rate ?? "0"}%
        </p>
      </div>
      <p className="workspace-notice">
        Development calculations only. Confirm applicability, rates, discount
        treatment and invoice requirements before live use. Tax applies after
        discounts and rounds per line.
      </p>
      {query.saved === "1" && (
        <p role="status" className="workspace-notice">
          Policy saved. Review the schedule below.
        </p>
      )}
      {query.error && (
        <p role="alert" className="workspace-notice workspace-error">
          {query.error === "conflict"
            ? "Schedule changed or date already taken. Review before trying again."
            : query.error === "fields"
              ? "Check the rate, effective date and all active item classifications. NONE requires a zero rate."
              : "Could not confirm the save. Review the schedule before retrying."}
        </p>
      )}
      <div className="tax-settings">
        {data.enabled ? (
          <form
            className="workspace-panel workspace-editor"
            action={publish.bind(null, data.policies.length)}
          >
            <h2>New policy version</h2>
            <label className="workspace-field">
              Mode
              <select name="mode" defaultValue={active?.mode ?? "NONE"}>
                <option value="NONE">None</option>
                <option value="INCLUSIVE">Inclusive · included in price</option>
                <option value="EXCLUSIVE">Exclusive · added to price</option>
              </select>
            </label>
            <label className="workspace-field">
              Rate (%)
              <input
                name="rate"
                type="number"
                min="0"
                max="100"
                step="0.0001"
                required
                defaultValue={active?.rate ?? "0"}
              />
            </label>
            <label className="workspace-field">
              Effective date
              <input
                type="date"
                name="effectiveDate"
                min={today}
                defaultValue={today}
                required
              />
            </label>
            <p>
              Today starts immediately. Future dates start at midnight in Sri
              Lanka. Saved versions cannot be edited. A later version replaces
              the previous one from its start time.
            </p>
            <h2>Item classifications</h2>
            <p>
              Classify all active items for inclusive or exclusive pricing. New
              items require a new version.
            </p>
            {data.items.map((i) => (
              <label className="workspace-field" key={i.key}>
                {i.key.startsWith("service:") ? "Service" : "Product"} ·{" "}
                {i.label}
                {i.active ? "" : " (inactive)"}
                <select
                  name={i.key}
                  defaultValue={active?.classifications[i.key] ?? ""}
                >
                  <option value="">Unclassified</option>
                  <option value="TAXABLE">Taxable</option>
                  <option value="EXEMPT">Exempt</option>
                  <option value="NON_TAXABLE">Non-taxable</option>
                </select>
              </label>
            ))}
            <button className="workspace-primary" type="submit">
              Save policy version
            </button>
          </form>
        ) : (
          <p>
            Tax configuration is locked outside development and test
            environments.
          </p>
        )}
        <section className="workspace-panel workspace-editor">
          <h2>Policy schedule</h2>
          {!data.policies.length && (
            <p>No versions saved. The development default is NONE.</p>
          )}
          {data.policies.map((p) => (
            <details key={p.id}>
              <summary>
                {p.id === data.activeId ? "Active · " : ""}
                {p.mode} · {p.rate}% ·{" "}
                {new Date(p.effectiveAt).toLocaleString("en-GB", {
                  timeZone: "Asia/Colombo",
                })}
              </summary>
              {data.items.map(
                (i) =>
                  p.classifications[i.key] && (
                    <p key={i.key}>
                      {i.label} ·{" "}
                      {p.classifications[i.key].replaceAll("_", " ")}
                    </p>
                  ),
              )}
            </details>
          ))}
        </section>
      </div>
    </WorkspaceShell>
  );
}
