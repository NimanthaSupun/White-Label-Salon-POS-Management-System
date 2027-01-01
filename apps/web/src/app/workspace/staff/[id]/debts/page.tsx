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
type Debt = {
  id: string;
  kind: "ADVANCE" | "LOAN";
  day: string;
  amount: string;
  reference: string;
  balance: string;
  due: string;
  deducted: boolean;
  schedule: { month: string; amount: string; remaining: string }[];
  recoveries: {
    kind: string;
    day: string;
    period: string | null;
    amount: string;
    reference: string;
  }[];
};
type Register = {
  today: string;
  through: string;
  name: string;
  archived: boolean;
  advances: string;
  loans: string;
  items: Debt[];
};
async function save(
  id: string,
  through: string,
  requestId: string,
  debtId: string | null,
  balance: string | null,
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
  const kind = form.get("kind");
  const response = await sessionApiRequest(
    `staff/${id}/debts`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        requestId,
        debtId,
        balance,
        kind,
        day: form.get("day"),
        amount: form.get("amount"),
        reference: form.get("reference"),
        confirmed: form.has("confirmed"),
        months: Number(form.get("months")),
        period: kind === "PAYROLL" ? through : form.get("period"),
      }),
    },
  );
  redirect(
    staffPath +
      "/" +
      id +
      "/debts?month=" +
      encodeURIComponent(through) +
      "&result=" +
      (response?.ok
        ? "saved"
        : response?.status === 400
          ? "invalid"
          : "review"),
  );
}
function Entry({
  id,
  register,
  debt,
  kind,
}: {
  id: string;
  register: Register;
  debt?: Debt;
  kind: "ADVANCE" | "LOAN" | "REPAY" | "PAYROLL";
}) {
  const { today, through } = register;
  const payroll = kind === "PAYROLL",
    loan = kind === "LOAN";
  const label = {
    ADVANCE: "Record salary advance",
    LOAN: "Record staff loan",
    REPAY: "Record bank repayment",
    PAYROLL: "Record payroll deduction",
  }[kind];
  return (
    <details>
      <summary>
        {label}
        {payroll ? " · " + through : ""}
      </summary>
      <form
        className="care-fields"
        action={save.bind(
          null,
          id,
          through,
          randomUUID(),
          debt?.id ?? null,
          debt?.balance ?? null,
        )}
      >
        <input type="hidden" name="kind" value={kind} />
        <label className="workspace-field">
          Amount (LKR)
          <input
            type="number"
            name="amount"
            min="0.01"
            step="0.01"
            max={payroll ? debt?.due : debt?.balance}
            required
          />
        </label>
        <label className="workspace-field">
          Transaction date
          <input
            type="date"
            name="day"
            min={debt?.day ?? "2000-01-01"}
            max={today}
            defaultValue={today}
            required
          />
        </label>
        {loan && (
          <>
            <label className="workspace-field">
              First deduction month
              <input
                name="period"
                type="month"
                defaultValue={today.slice(0, 7)}
                required
              />
            </label>
            <label className="workspace-field">
              Monthly installments
              <input name="months" type="number" min="1" max="120" required />
            </label>
            <p>
              Interest-free. Any extra cents go to the earliest installments.
            </p>
          </>
        )}
        <label className="workspace-field">
          {payroll
            ? "Unique payslip line reference"
            : "Unique bank transfer reference"}
          <input
            name="reference"
            required
            minLength={3}
            maxLength={80}
            placeholder="e.g. TX-2027-001"
          />
        </label>
        <p>
          Use letters, digits, dots, hyphens, underscores or slashes. Never
          enter bank account details.
        </p>
        <label className="care-consent">
          <input type="checkbox" name="confirmed" required />
          {payroll
            ? "I verified the deduction on finalized payroll for " +
              through +
              ". Only one entry per debt per month is allowed."
            : "I verified this completed bank transfer."}
        </label>
        <button className="workspace-primary">
          Save{" "}
          {payroll
            ? "deduction"
            : debt
              ? "repayment"
              : loan
                ? "loan"
                : "advance"}
        </button>
      </form>
    </details>
  );
}
export default async function Debts({
  params,
  searchParams,
}: PageProps<"/workspace/staff/[id]/debts">) {
  const [{ id }, query, access] = await Promise.all([
    params,
    searchParams,
    staffAccess(),
  ]);
  if (!staffIdPattern.test(id)) notFound();
  if (!access) return <WorkspaceUnavailable path={staffPath} />;
  if (!access.session.capabilities.includes("finance:manage"))
    redirect(staffPath);
  const month =
    typeof query.month === "string" &&
    /^20\d\d-(0[1-9]|1[0-2])$/.test(query.month)
      ? query.month
      : "";
  const result = await readStaff<Register>(
    `staff/${id}/debts${month ? "?month=" + month : ""}`,
    access.request,
  );
  if (result.status === "missing") notFound();
  if (result.status !== "ready")
    return <WorkspaceUnavailable path={staffPath} />;
  const register = result.data;
  const { name, through, today, archived, advances, loans, items } = register;
  return (
    <WorkspaceShell section="staff" {...access.session}>
      <Link href={staffPath + "/" + id} className="staff-link staff-back">
        ← {name}
      </Link>
      <div className="workspace-heading">
        <div>
          <h1>Salary advances and loans</h1>
          <p>{name} · Current outstanding balances</p>
        </div>
      </div>
      {query.result && (
        <p className="workspace-notice" role="status">
          {query.result === "saved"
            ? "Staff ledger updated."
            : query.result === "invalid"
              ? "Review the date, first month, amount and reference."
              : "Entry unconfirmed. Check the latest balance, deduction history and reference before retrying."}
        </p>
      )}
      <div
        className="staff-profile"
        key={through + items.map((d) => d.balance).join(",")}
      >
        <section className="workspace-panel workspace-editor">
          <h2>Advances · LKR {advances}</h2>
          <h2>Loans · LKR {loans}</h2>
          <p>
            Record completed transfers and finalized deductions only. Entries
            are permanent. No money moves and the cash drawer stays unchanged.
          </p>
          {!archived && (
            <>
              <Entry register={register} id={id} kind="ADVANCE" />
              <Entry register={register} id={id} kind="LOAN" />
            </>
          )}
          <form
            className="care-fields"
            action={staffPath + "/" + id + "/debts"}
          >
            <label className="workspace-field">
              Payroll month
              <input
                type="month"
                name="month"
                defaultValue={through}
                required
              />
            </label>
            <button className="workspace-primary">Review deductions</button>
          </form>
          <p>
            Due includes unpaid installments through {through}. Repayments cover
            the oldest amounts first. Advances fall due in the issue month.
          </p>
        </section>
        {items.map((d) => (
          <section
            className="workspace-panel workspace-editor"
            key={d.id}
            style={{ overflowWrap: "anywhere" }}
          >
            <h2>
              {d.kind === "LOAN" ? "Loan" : "Advance"} · {d.day}
            </h2>
            <p>
              {d.reference} · LKR {d.amount} issued
            </p>
            <strong>Outstanding · LKR {d.balance}</strong>
            <p>
              Due through {through} · LKR {d.due}
            </p>
            <details>
              <summary>Schedule and repayments</summary>
              {d.schedule.map((s) => (
                <p key={s.month}>
                  {s.month} · LKR {s.amount} · {s.remaining} remaining
                </p>
              ))}
              {d.recoveries.map((r) => (
                <p key={r.reference}>
                  {r.day} ·{" "}
                  {r.period ? "Payroll " + r.period : "Bank repayment"} · LKR{" "}
                  {r.amount} · {r.reference}
                </p>
              ))}
            </details>
            {d.balance !== "0.00" && (
              <Entry id={id} register={register} debt={d} kind="REPAY" />
            )}
            {d.deducted ? (
              <p>Deduction recorded for {through}.</p>
            ) : (
              d.due !== "0.00" &&
              through <= today.slice(0, 7) && (
                <Entry id={id} register={register} debt={d} kind="PAYROLL" />
              )
            )}
          </section>
        ))}
      </div>
    </WorkspaceShell>
  );
}
