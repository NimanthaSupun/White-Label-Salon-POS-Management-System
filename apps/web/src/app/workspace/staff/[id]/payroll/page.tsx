import { DocumentLink } from "@/features/document-link";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { staffIdPattern, staffPath } from "@/features/staff/staff";
import { staffAccess, readStaff } from "@/features/staff/staff-access";
import { sessionApiRequest } from "@/features/auth/session";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const instant = false;
const labels = {
  basic: "Basic salary",
  allowances: "Allowances",
  overtime: "Overtime pay",
  noPay: "No-pay deduction",
  apit: "APIT",
  epfBase: "EPF earnings base",
  etfBase: "ETF earnings base",
  employeeRate: "Employee EPF (%)",
  employerRate: "Employer EPF (%)",
  etfRate: "Employer ETF (%)",
};
type Review = {
  name: string;
  month: string;
  closed: boolean;
  days: { day: string; kind: string }[];
  defaults: null | {
    id?: string;
    month: string;
    basic: string;
    allowances: string;
  };
  latest: null | {
    id: string;
    status: string;
    events: { kind: string; reference: string | null }[];
    revision: number;
    createdAt: string;
    snapshot: {
      inputs: Record<string, string>;
      lines: string[][];
      sources: { alreadyRecorded: boolean }[];
    };
  };
};
async function salary(
  id: string,
  month: string,
  previous: string | null,
  requestId: string,
  form: FormData,
) {
  "use server";
  const access = await staffAccess();
  if (
    !access?.request.origin ||
    !access.session.capabilities.includes("finance:manage") ||
    !staffIdPattern.test(id)
  )
    redirect(staffPath);
  const response = await sessionApiRequest(
    `staff/${id}/payroll/salary`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        requestId,
        month,
        previous,
        confirmed: form.has("salaryConfirmed"),
        basic: form.get("salaryBasic"),
        allowances: form.get("salaryAllowances"),
      }),
    },
  );
  redirect(
    staffPath +
      "/" +
      id +
      "/payroll?month=" +
      encodeURIComponent(month) +
      "&result=" +
      (response?.ok ? "updated" : "check"),
  );
}
async function save(
  id: string,
  month: string,
  revision: number,
  requestId: string,
  form: FormData,
) {
  "use server";
  const access = await staffAccess();
  if (
    !access?.request.origin ||
    !access.session.capabilities.includes("finance:manage") ||
    !staffIdPattern.test(id)
  )
    redirect(staffPath);
  const values = Object.fromEntries(
    Object.keys(labels).map((k) => [k, form.get(k)]),
  );
  const response = await sessionApiRequest(
    `staff/${id}/payroll`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({ requestId, month, revision, values }),
    },
  );
  redirect(
    staffPath +
      "/" +
      id +
      "/payroll?month=" +
      encodeURIComponent(month) +
      "&result=" +
      (response?.ok
        ? "saved"
        : response?.status === 400
          ? "invalid"
          : "review"),
  );
}
async function change(
  id: string,
  month: string,
  draft: string,
  action: string,
  requestId: string,
  form: FormData,
) {
  "use server";
  const access = await staffAccess();
  if (
    !access?.request.origin ||
    !access.session.capabilities.includes("finance:manage") ||
    !staffIdPattern.test(id) ||
    !staffIdPattern.test(draft)
  )
    redirect(staffPath);
  const response = await sessionApiRequest(
    `staff/${id}/payroll/${draft}/action`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        requestId,
        action,
        confirmed: form.has("confirmed"),
        verified: form.has("verified"),
        amount: form.get("amount"),
        reference: form.get("reference"),
        reason: form.get("reason"),
      }),
    },
  );
  redirect(
    staffPath +
      "/" +
      id +
      "/payroll?month=" +
      encodeURIComponent(month) +
      "&result=" +
      (response?.ok ? "updated" : "check"),
  );
}
type Contributions = {
  employee: string;
  employer: string;
  etf: string;
  items: {
    staffId: string;
    name: string;
    employee: string;
    employer: string;
    etf: string;
  }[];
};
function Actions({
  id,
  month,
  draft,
}: {
  id: string;
  month: string;
  draft: NonNullable<Review["latest"]>;
}) {
  const submit = (action: string) =>
    change.bind(null, id, month, draft.id, action, randomUUID());
  if (draft.status === "REVERSED")
    return (
      <p>Approval reversed. Save a new revision before approving again.</p>
    );
  if (draft.status === "PAID")
    return (
      <>
        <DocumentLink kind="payslip" id={draft.id} />
        <p>
          Payment recorded ·{" "}
          {draft.events.find((e) => e.kind === "PAID")?.reference}
        </p>
      </>
    );
  if (draft.status === "DRAFT")
    return draft.snapshot.sources.some((d) => d.alreadyRecorded) ? (
      <p>Resolve existing external payroll deductions before approval.</p>
    ) : (
      <details>
        <summary>Approve payroll</summary>
        <form className="care-fields" action={submit("APPROVED")}>
          <label className="care-consent">
            <input type="checkbox" required name="verified" /> I verified the
            earnings, deductions, tax and contribution rules with a qualified
            payroll adviser.
          </label>
          <label className="care-consent">
            <input type="checkbox" required name="confirmed" /> Lock this
            revision and apply the listed debt deductions.
          </label>
          <button className="workspace-primary">
            Approve and settle deductions
          </button>
        </form>
      </details>
    );
  return (
    <>
      <details>
        <summary>Record completed bank payment</summary>
        <form className="care-fields" action={submit("PAID")}>
          <label className="workspace-field">
            Bank reference
            <input name="reference" required minLength={3} maxLength={80} />
          </label>
          <label className="workspace-field">
            Net paid (LKR)
            <input name="amount" type="number" min="0" step="0.01" required />
          </label>
          <label className="care-consent">
            <input type="checkbox" name="confirmed" required /> I verified the
            external payment. This locks the payslip permanently.
          </label>
          <button className="workspace-primary">Record payment</button>
        </form>
      </details>
      <details>
        <summary>Reverse unpaid approval</summary>
        <form className="care-fields" action={submit("REVERSED")}>
          <label className="workspace-field">
            Correction reason
            <input name="reason" required maxLength={300} />
          </label>
          <label className="care-consent">
            <input type="checkbox" name="confirmed" required /> No salary was
            paid. Restore this revision’s debt deductions.
          </label>
          <button className="workspace-primary">Reverse approval</button>
        </form>
      </details>
    </>
  );
}
export default async function Payroll({
  params,
  searchParams,
}: PageProps<"/workspace/staff/[id]/payroll">) {
  const [{ id }, query, access] = await Promise.all([
    params,
    searchParams,
    staffAccess(),
  ]);
  if (!staffIdPattern.test(id)) notFound();
  if (!access) return <WorkspaceUnavailable path={staffPath} />;
  if (!access.session.capabilities.includes("finance:manage"))
    redirect(staffPath);
  const selected =
    typeof query.month === "string" &&
    /^20\d\d-(0[1-9]|1[0-2])$/.test(query.month)
      ? query.month
      : "";
  const result = await readStaff<Review>(
    `staff/${id}/payroll${selected ? "?month=" + selected : ""}`,
    access.request,
  );
  if (result.status === "missing") notFound();
  if (result.status !== "ready")
    return <WorkspaceUnavailable path={staffPath} />;
  const { name, month, closed, days, latest } = result.data;
  const defaults = result.data.defaults;
  const report =
    query.report === "1"
      ? await readStaff<Contributions>(
          `staff/${id}/payroll/contributions?month=${month}`,
          access.request,
        )
      : null;
  const profile = staffPath + "/" + id,
    path = profile + "/payroll";
  const count = (kind: string) => days.filter((r) => r.kind === kind).length;
  return (
    <WorkspaceShell section="staff" {...access.session}>
      <Link href={profile} className="staff-link staff-back">
        ← {name}
      </Link>
      <div className="workspace-heading">
        <div>
          <h1>Payroll review</h1>
          <p>{name} · LKR · External payments only</p>
        </div>
      </div>
      {query.result && (
        <p className="workspace-notice" role="status">
          {query.result === "updated"
            ? "Payroll updated."
            : query.result === "check"
              ? "Action unconfirmed. Review the current status, source balances, payment amount and reference."
              : query.result === "saved"
                ? "Payroll draft saved."
                : query.result === "invalid"
                  ? "Check amounts, percentages and negative net pay."
                  : "Could not confirm the draft. Review the latest revision, employment dates and attendance."}
        </p>
      )}
      <div className="staff-profile" key={month + (defaults?.id ?? "")}>
        <section className="workspace-panel workspace-editor">
          <form className="care-fields" action={path}>
            <label className="workspace-field">
              Pay period
              <input type="month" name="month" defaultValue={month} required />
            </label>
            <button className="workspace-primary">View period</button>
          </form>
          <h2>
            {month} · {closed ? "Attendance closed" : "Attendance open"}
          </h2>
          <p>
            {count("WORK")} worked · {count("HALF")} half-days ·{" "}
            {count("LEAVE")} leave
          </p>
          <Link
            className="staff-link"
            href={profile + "/attendance?date=" + month + "-01"}
          >
            Review attendance
          </Link>
          <Link className="staff-link" href={profile + "/debts?month=" + month}>
            Review advances and loans
          </Link>
          {defaults?.id && (
            <p>
              Salary from {defaults.month} · LKR {defaults.basic} basic +{" "}
              {defaults.allowances} allowances
            </p>
          )}
          {(!latest || ["DRAFT", "REVERSED"].includes(latest.status)) && (
            <details>
              <summary>Set salary from {month}</summary>
              <form
                className="care-fields"
                action={salary.bind(
                  null,
                  id,
                  month,
                  defaults?.id ?? null,
                  randomUUID(),
                )}
              >
                <label className="workspace-field">
                  Monthly basic salary
                  <input
                    name="salaryBasic"
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    defaultValue={defaults?.basic}
                  />
                </label>
                <label className="workspace-field">
                  Monthly allowances
                  <input
                    name="salaryAllowances"
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    defaultValue={defaults?.allowances}
                  />
                </label>
                <label className="care-consent">
                  <input type="checkbox" name="salaryConfirmed" required /> Use
                  these amounts until the next scheduled change. Recalculate any
                  affected drafts.
                </label>
                <button className="workspace-primary">
                  Save salary schedule
                </button>
              </form>
            </details>
          )}
          {!closed && (
            <p>
              Calculation requires a reviewed, closed month. Closing attendance
              permanently locks the register.
            </p>
          )}
        </section>
        {report?.status === "ready" ? (
          <section className="workspace-panel workspace-editor">
            <h2>Salon contributions · {month}</h2>
            <p>
              Approved and paid payroll only. Internal review, unsuitable for
              statutory filing.
            </p>
            {report.data.items.map((r) => (
              <p key={r.staffId}>
                {r.name} · Employee EPF {r.employee} · Employer EPF {r.employer}{" "}
                · ETF {r.etf}
              </p>
            ))}
            <strong>
              Total employee EPF {report.data.employee} · Employer EPF{" "}
              {report.data.employer} · ETF {report.data.etf}
            </strong>
          </section>
        ) : (
          <Link
            prefetch={false}
            className="staff-link"
            href={path + "?month=" + month + "&report=1"}
          >
            {report
              ? "Retry contribution summary"
              : "Review salon contributions"}
          </Link>
        )}
        {latest && (
          <section className="workspace-panel workspace-editor">
            <h2>
              {latest.status} · Revision {latest.revision}
            </h2>
            <p>
              Saved{" "}
              {new Date(latest.createdAt).toLocaleString("en-GB", {
                timeZone: "Asia/Colombo",
              })}{" "}
              Colombo time.
            </p>
            {latest.snapshot.sources.some((d) => d.alreadyRecorded) && (
              <p role="status">
                Previously recorded payroll recoveries are excluded. This draft
                only proposes additional deductions.
              </p>
            )}
            <dl>
              {latest.snapshot.lines.map(([label, amount]) => (
                <div
                  key={label}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                    paddingBlock: 5,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <dt>{label}</dt>
                  <dd style={{ margin: 0 }}>
                    <strong>{amount}</strong>
                  </dd>
                </div>
              ))}
            </dl>
            <form method="post" action={path + "/export?draft=" + latest.id}>
              <button className="workspace-primary">
                {latest.status === "DRAFT"
                  ? "Download draft PDF"
                  : latest.status === "PAID"
                    ? "Download final payslip"
                    : "Download " + latest.status.toLowerCase() + " PDF"}
              </button>
            </form>
            <Actions id={id} month={month} draft={latest} />
          </section>
        )}
        {closed &&
          (!latest || ["DRAFT", "REVERSED"].includes(latest.status)) && (
            <section className="workspace-panel workspace-editor">
              <h2>{latest ? "Recalculate draft" : "Calculate draft"}</h2>
              <p>
                Use reviewed monthly figures. Enter zero where inapplicable.
                Confirm coverage, earnings bases, rates, overtime, no-pay and
                tax with your payroll adviser.
              </p>
              <p>
                Commission and unpaid scheduled deductions come from the
                ledgers. This saves a private estimate without settling debt,
                paying staff or filing returns.
              </p>
              <form
                className="care-fields"
                action={save.bind(
                  null,
                  id,
                  month,
                  latest?.revision ?? 0,
                  randomUUID(),
                )}
              >
                {!latest && defaults && (
                  <p>
                    Basic salary and allowances carry forward from{" "}
                    {defaults.month}. Review for {month}.
                  </p>
                )}
                {Object.entries(labels).map(([k, label]) => (
                  <label className="workspace-field" key={k}>
                    {label}
                    <input
                      required
                      type="number"
                      min="0"
                      max={k.endsWith("Rate") ? 100 : 999999999999.99}
                      step="0.01"
                      name={k}
                      readOnly={
                        !!defaults?.id && (k === "basic" || k === "allowances")
                      }
                      defaultValue={
                        defaults?.id && (k === "basic" || k === "allowances")
                          ? defaults[k]
                          : (latest?.snapshot.inputs[k] ??
                            (k === "basic" || k === "allowances"
                              ? defaults?.[k]
                              : undefined))
                      }
                    />
                  </label>
                ))}
                <button className="workspace-primary">
                  Save payroll draft
                </button>
              </form>
            </section>
          )}
      </div>
    </WorkspaceShell>
  );
}
