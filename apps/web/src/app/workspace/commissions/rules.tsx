import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import { formatCatalogPrice } from "@/features/catalog/catalog";

export type Rule = {
  id: string;
  channel: string;
  label: string;
  method: string;
  rate: string;
  effectiveAt: string;
  state: string;
};
type Channel = "SERVICE" | "RETAIL";
export type Schedule = {
  today: string;
  version: number;
  rules: Rule[];
  options: Record<Channel, { target: string; label: string }[]>;
};
export const path = "/workspace/commissions";
export const money = (amount: string) => formatCatalogPrice("LKR", amount);
export const time = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Colombo",
  dateStyle: "medium",
  timeStyle: "medium",
});
export function rateLabel(rule: Rule) {
  if (rule.method === "DISABLED") return "Disabled";
  if (rule.method === "PERCENT") return rule.rate + "%";
  const [whole, part = ""] = rule.rate.split(".");
  return money(whole + "." + part.padEnd(2, "0")) + " per unit";
}
async function saveRule(
  channel: Channel,
  version: number,
  requestId: string,
  form: FormData,
) {
  "use server";
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (
    session.status !== "ready" ||
    !session.capabilities.includes("commissions:manage")
  )
    redirect("/workspace");
  const result = await sessionApiRequest("commissions/rules", request, {
    method: "POST",
    csrfToken: session.csrfToken,
    body: JSON.stringify({
      channel,
      version,
      requestId,
      method: form.get("method"),
      target: form.get("target"),
      rate: form.get("rate"),
      effectiveDate: form.get("effectiveDate"),
    }),
  });
  const status = result?.ok
    ? "saved"
    : result?.status === 409
      ? "conflict"
      : result?.status === 400
        ? "invalid"
        : "unknown";
  redirect(`${path}?view=${channel}&result=${status}`);
}
export function Rules({
  data,
  channel,
  result,
}: {
  data: Schedule;
  channel: Channel;
  result?: string | string[];
}) {
  const rules = data.rules.filter((r) => r.channel === channel);
  return (
    <>
      {result === "saved" ? (
        <p className="workspace-notice" role="status">
          Rule saved. Check its start time below.
        </p>
      ) : result ? (
        <p className="workspace-notice workspace-error" role="alert">
          {result === "conflict"
            ? "The rules changed or a version already starts at that time. Review the schedule."
            : result === "invalid"
              ? "Check the target, amount and start date. Use zero to disable a rule."
              : "Save could not be confirmed. Check the schedule before retrying."}
        </p>
      ) : null}
      <div className="commission-grid">
        <form
          action={saveRule.bind(null, channel, data.version, randomUUID())}
          className="workspace-panel workspace-editor"
        >
          <h2>New {channel.toLowerCase()} rule</h2>
          <label className="workspace-field">
            Applies to
            <select required name="target" defaultValue="">
              <option value="">Choose a target</option>
              {data.options[channel].map((o) => (
                <option value={o.target} key={o.target}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="workspace-field">
            Calculation
            <select name="method">
              <option value="PERCENT">Percentage of eligible amount</option>
              <option value="FIXED">Fixed LKR per unit</option>
              <option value="DISABLED">Disable this rule</option>
            </select>
          </label>
          <label className="workspace-field">
            Percentage or unit amount
            <input type="number" required min="0" step="0.0001" name="rate" />
          </label>
          <small>
            Use 0–100% with up to four decimal places, or a fixed amount with up
            to two. A zero rate stops commission. Disabling a rule with zero
            allows the next matching rule.
          </small>
          <label className="workspace-field">
            Effective date
            <input
              type="date"
              name="effectiveDate"
              min={data.today}
              defaultValue={data.today}
              required
            />
          </label>
          <small>
            Today starts immediately. Future dates start at midnight in Sri
            Lanka. Versions are permanent. A new version replaces the same
            target from its effective date.
          </small>
          <button type="submit" className="workspace-primary">
            Publish rule
          </button>
        </form>
        <section className="workspace-panel workspace-editor">
          <h2>Rule schedule</h2>
          <p>
            Priority runs from staff member to specific item, category, staff
            grade, then salon default. Only the first match applies.
          </p>
          <p>
            Eligible amounts exclude discounts and tax. Fixed commissions cannot
            exceed that amount. Unassigned lines and lines without rules earn
            nothing.
          </p>
          {!rules.length && (
            <p className="workspace-notice">
              No {channel.toLowerCase()} rules configured.
            </p>
          )}
          {rules.map((r) => (
            <article className="commission-row" key={r.id}>
              <strong>
                {r.label} · {rateLabel(r)}
              </strong>
              <span>
                {r.state} · {time.format(new Date(r.effectiveAt))}
              </span>
            </article>
          ))}
        </section>
      </div>
    </>
  );
}
