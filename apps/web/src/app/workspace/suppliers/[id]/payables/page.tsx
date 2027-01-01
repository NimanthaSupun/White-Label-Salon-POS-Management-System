import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import {
  readSuppliers,
  supplierAccess,
} from "@/features/suppliers/supplier-access";
import { supplierIdPattern } from "@/features/suppliers/suppliers";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";
import { Amount, Confirm, label, money } from "../../../finance/controls";
import "../../../finance/finance.css";
import { saveSplit, savePayable } from "./actions";

export const instant = false;
export const metadata = { title: "Supplier balance | Salon POS" };
type Receipt = {
  id: string;
  number: string;
  amount: string;
  receivedOn: string;
};
type RecordLine = {
  id: string;
  reference: string;
  amount: string;
  actor: string;
};
type Invoice = RecordLine & {
  number: string;
  issuedOn: string;
  dueOn: string;
  balance: string;
  status: string;
  returnLines: { id: string; label: string }[];
  settlements: (RecordLine & {
    groupId: string | null;
    groupTotal?: string;
    correction: {
      actor: string;
      at: string;
      reason: string;
      replacementId: string | null;
    } | null;
    returnLineId?: string;
    returnQuantity?: string;
    returnReason?: string;
    kind: string;
    method: string | null;
    appliedOn: string;
  })[];
};
type Statement = {
  name: string;
  today: string;
  page: number;
  hasNext: boolean;
  receipts: Receipt[];
  openInvoices: { id: string; reference: string; balance: string }[];
  invoices: Invoice[];
  totals: Record<string, string>;
};
const messages = new Map(
  Object.entries({
    split:
      "Enter positive amounts for 2 to 20 invoices. Check the total, date and reference.",
    corrected: "This payment was already corrected. Review its history.",
    saved: "Recorded. Check the updated supplier balance.",
    duplicate:
      "This receipt or reference was already recorded. Review the ledger.",
    stock:
      "Check the original retail batch. Only valued stock remaining from that receipt line can be returned.",
    balance: "The amount exceeds the remaining balance. Check recent entries.",
    unknown: "The result is uncertain. Check the ledger before retrying.",
    invalid:
      "Check the dates, amount and reference. Use the exact goods receipt cost for an invoice.",
  }),
);
function Reference() {
  return (
    <label className="workspace-field">
      External reference
      <input name="reference" maxLength={80} required autoComplete="off" />
      <small>
        Letters, digits, dots, underscores, slashes and hyphens. Never enter a
        card number.
      </small>
    </label>
  );
}
export default async function Payables({
  params,
  searchParams,
}: PageProps<"/workspace/suppliers/[id]/payables">) {
  const [{ id }, query, access] = await Promise.all([
    params,
    searchParams,
    supplierAccess(),
  ]);
  if (!supplierIdPattern.test(id)) notFound();
  const profile = `/workspace/suppliers/${id}` as const;
  const path = `${profile}/payables` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.session.capabilities.includes("finance:manage"))
    redirect(profile);
  const page =
    typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page)
      ? Number(query.page)
      : 1;
  const result = await readSuppliers<Statement>(
    `suppliers/${id}/payables?page=${page}`,
    access.request,
  );
  if (result.status === "missing") notFound();
  if (result.status !== "ready") return <WorkspaceUnavailable path={path} />;
  const data = result.data;
  const notice = messages.get(String(query.result));
  return (
    <WorkspaceShell section="suppliers" {...access.session}>
      <Link href={profile} className="catalog-link">
        ← Supplier profile
      </Link>
      <div className="finance workspace-editor">
        <div className="workspace-heading">
          <h1>{data.name}</h1>
          <p>Supplier balance · LKR · {data.today}</p>
        </div>
        {notice && (
          <p className="workspace-notice" role="status">
            {notice}
          </p>
        )}
        <section className="workspace-panel workspace-editor">
          <h2>Outstanding · LKR {money(data.totals.outstanding)}</h2>
          {["invoiced", "paid", "credits", "overdue"].map((k) => (
            <div key={k} className="fin-line">
              <span>{k}</span>
              <strong>{money(data.totals[k])}</strong>
            </div>
          ))}
          <p>
            Only approved invoices count. Record payments already made outside
            the till. This ledger does not send money or change drawer, expense
            or stock totals.
          </p>
        </section>
        <section className="workspace-panel workspace-editor">
          <h2>Receipts awaiting approval</h2>
          <p>
            Approve one invoice per posted receipt only when the supplier
            invoice matches its total cost. Entries are permanent.
          </p>
          {!data.receipts.length && <p>No eligible receipts on this page.</p>}
          {data.receipts.map((r) => (
            <details key={r.id}>
              <summary>
                {r.number} · {r.receivedOn} · LKR {money(r.amount)}
              </summary>
              <form
                className="workspace-editor"
                action={savePayable.bind(null, id, r.id, null, randomUUID())}
              >
                <Reference />
                <Amount title="Confirm invoice total" />
                <div className="fin-grid">
                  <label className="workspace-field">
                    Invoice date
                    <input
                      name="issuedOn"
                      type="date"
                      max={data.today}
                      required
                    />
                  </label>
                  <label className="workspace-field">
                    Due date
                    <input name="dueOn" type="date" required />
                  </label>
                </div>
                <Confirm title="I checked this invoice against the posted receipt." />
                <button className="workspace-primary">Approve invoice</button>
              </form>
            </details>
          ))}
        </section>
        <h2>Invoice ledger</h2>
        {data.openInvoices.length >= 2 && (
          <section className="workspace-panel">
            <details>
              <summary>Split one payment across invoices</summary>
              <form
                className="workspace-editor"
                action={saveSplit.bind(null, id, null, randomUUID())}
              >
                <p>
                  Record one external payment. Fill in 2 to 20 allocations that
                  add up to its total. Leave other invoices blank.
                </p>
                <Reference />
                <Amount title="Payment total" />
                <label className="workspace-field">
                  Payment method
                  <select name="splitMethod" required defaultValue="">
                    <option value="">Select method</option>
                    <option value="BANK_TRANSFER">Bank transfer</option>
                    <option value="CARD">Card payment</option>
                    <option value="CASH">Cash outside drawer</option>
                  </select>
                </label>
                <label className="workspace-field">
                  Payment date
                  <input
                    type="date"
                    name="appliedOn"
                    required
                    max={data.today}
                    defaultValue={data.today}
                  />
                </label>
                {data.openInvoices.map((bill) => (
                  <label className="workspace-field" key={bill.id}>
                    {" "}
                    {bill.reference} · LKR {money(bill.balance)} outstanding
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={bill.balance}
                      name={"allocate:" + bill.id}
                      placeholder="Amount to apply"
                    />
                  </label>
                ))}
                <Confirm title="I checked the payment and every allocation." />
                <button className="workspace-primary">
                  Post split payment
                </button>
              </form>
            </details>
          </section>
        )}
        {!data.invoices.length && <p>No approved invoices on this page.</p>}
        {data.invoices.map((i) => (
          <section className="workspace-panel workspace-editor" key={i.id}>
            <h3>
              {i.reference} · {i.number} · {label(i.status)}
            </h3>
            <p>
              Issued {i.issuedOn} · Due {i.dueOn} · Approved by {i.actor}
            </p>
            <strong>
              LKR {money(i.balance)} outstanding of {money(i.amount)}
            </strong>
            {i.settlements.map((s) => (
              <article key={s.id}>
                <div className="fin-line">
                  <span>
                    {s.groupId && (
                      <>
                        Split payment · LKR {money(s.groupTotal!)} total
                        <br />
                      </>
                    )}
                    {s.appliedOn} · {label(s.method ?? s.kind)} · {s.reference}{" "}
                    · {s.actor}
                    {s.returnLineId && (
                      <>
                        <br />
                        Supplier return ·{" "}
                        {
                          i.returnLines.find((l) => l.id === s.returnLineId)
                            ?.label
                        }{" "}
                        · Quantity {s.returnQuantity} · {s.returnReason}
                      </>
                    )}
                  </span>
                  <strong>
                    {s.correction ? (
                      <del>{money(s.amount)}</del>
                    ) : (
                      <>−{money(s.amount)}</>
                    )}
                  </strong>
                </div>
                {s.correction ? (
                  <p>
                    {s.correction.replacementId
                      ? "Replaced by " +
                        i.settlements.find(
                          (row) => row.id === s.correction?.replacementId,
                        )?.reference
                      : "Reversed"}{" "}
                    · {s.correction.reason} · {s.correction.actor} ·{" "}
                    {new Date(s.correction.at).toLocaleString("en-GB", {
                      timeZone: "Asia/Colombo",
                    })}
                  </p>
                ) : s.groupId ? (
                  <details>
                    <summary>
                      Reverse entire split payment · {s.reference}
                    </summary>
                    <form
                      className="workspace-editor"
                      action={saveSplit.bind(null, id, s.groupId, randomUUID())}
                    >
                      <p>
                        This reverses LKR {money(s.groupTotal!)} across every
                        invoice in this payment. Record the corrected split
                        separately.
                      </p>
                      <label className="workspace-field">
                        Reason
                        <input
                          name="reason"
                          minLength={3}
                          maxLength={250}
                          required
                        />
                      </label>
                      <Confirm title="Reverse all allocations for this payment." />
                      <button className="workspace-primary">
                        Reverse split payment
                      </button>
                    </form>
                  </details>
                ) : (
                  s.kind === "PAYMENT" && (
                    <details>
                      <summary>Correct payment · {s.reference}</summary>
                      <p>
                        Only the ledger changes. No money moves. The original
                        payment stays visible.
                      </p>
                      {(["REPLACE", "REVERSE"] as const).map((mode) => (
                        <details key={mode}>
                          <summary>
                            {mode === "REPLACE"
                              ? "Replace payment"
                              : "Reverse without replacement"}
                          </summary>
                          <form
                            className="workspace-editor"
                            action={savePayable.bind(
                              null,
                              id,
                              null,
                              i.id,
                              randomUUID(),
                            )}
                          >
                            <input
                              type="hidden"
                              name="paymentId"
                              value={s.id}
                            />
                            <input
                              type="hidden"
                              name="correction"
                              value={mode}
                            />
                            {mode === "REPLACE" && (
                              <>
                                <label className="workspace-field">
                                  Correct amount (LKR)
                                  <input
                                    name="amount"
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    required
                                    defaultValue={s.amount}
                                  />
                                </label>
                                <label className="workspace-field">
                                  Correct reference
                                  <input
                                    name="reference"
                                    required
                                    maxLength={80}
                                    defaultValue={s.reference}
                                  />
                                </label>
                                <label className="workspace-field">
                                  Method
                                  <select
                                    name="newMethod"
                                    defaultValue={s.method ?? ""}
                                  >
                                    <option value="BANK_TRANSFER">
                                      Bank transfer
                                    </option>
                                    <option value="CARD">Card payment</option>
                                    <option value="CASH">
                                      Cash outside drawer
                                    </option>
                                  </select>
                                </label>
                                <label className="workspace-field">
                                  Payment date
                                  <input
                                    name="appliedOn"
                                    type="date"
                                    required
                                    min={i.issuedOn}
                                    max={data.today}
                                    defaultValue={s.appliedOn}
                                  />
                                </label>
                              </>
                            )}
                            <label className="workspace-field">
                              Correction reason
                              <input
                                name="reason"
                                required
                                minLength={3}
                                maxLength={250}
                              />
                            </label>
                            <Confirm title="I checked the external payment record and confirm this correction." />
                            <button className="workspace-primary">
                              {mode === "REPLACE"
                                ? "Save replacement"
                                : "Confirm reversal"}
                            </button>
                          </form>
                        </details>
                      ))}
                    </details>
                  )
                )}
              </article>
            ))}
            {i.status !== "SETTLED" && i.returnLines.length > 0 && (
              <details>
                <summary>Return stock to supplier</summary>
                <form
                  className="workspace-editor"
                  action={savePayable.bind(null, id, null, i.id, randomUUID())}
                >
                  <p>
                    Use one credit note for one original retail batch. Include
                    expired units only if the supplier accepted them. Do not
                    record this credit again.
                  </p>
                  <input name="method" type="hidden" value="RETURN" />
                  <label className="workspace-field">
                    Receipt line and original cost
                    <select name="returnLineId" defaultValue="" required>
                      <option value="">Select batch</option>
                      {i.returnLines.map((l) => (
                        <option value={l.id} key={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="workspace-field">
                    Quantity returned
                    <input
                      type="number"
                      name="returnQuantity"
                      min="0.001"
                      step="0.001"
                      required
                    />
                  </label>
                  <Amount title="Credit at original cost" />
                  <Reference />
                  <label className="workspace-field">
                    Credit date
                    <input
                      type="date"
                      name="appliedOn"
                      min={i.issuedOn}
                      max={data.today}
                      defaultValue={data.today}
                      required
                    />
                  </label>
                  <label className="workspace-field">
                    Reason
                    <input
                      name="returnReason"
                      required
                      minLength={3}
                      maxLength={250}
                    />
                  </label>
                  <Confirm title="The supplier accepted the goods and issued this credit. Remove the stock and reduce this invoice." />
                  <button className="workspace-primary">
                    Post supplier return
                  </button>
                </form>
              </details>
            )}
            {i.status !== "SETTLED" && (
              <details>
                <summary>Record payment or credit note</summary>
                <form
                  className="workspace-editor"
                  action={savePayable.bind(null, id, null, i.id, randomUUID())}
                >
                  <label className="workspace-field">
                    Entry
                    <select required name="method" defaultValue="">
                      <option value="">Select entry</option>
                      <option value="BANK_TRANSFER">Bank transfer</option>
                      <option value="CARD">Card payment</option>
                      <option value="CASH">Cash outside drawer</option>
                      <option value="CREDIT">
                        Supplier credit note (no stock change)
                      </option>
                    </select>
                  </label>
                  <Amount />
                  <Reference />
                  <label className="workspace-field">
                    Payment or credit date
                    <input
                      name="appliedOn"
                      type="date"
                      defaultValue={data.today}
                      min={i.issuedOn}
                      max={data.today}
                      required
                    />
                  </label>
                  <Confirm title="I verified this payment or credit note. This entry is permanent." />
                  <button className="workspace-primary">Record entry</button>
                </form>
              </details>
            )}
          </section>
        ))}
        <nav className="fin-row">
          {page > 1 && (
            <Link href={path + "?page=" + (page - 1)}>Previous</Link>
          )}
          Page {page}
          {data.hasNext && (
            <Link href={path + "?page=" + (page + 1)}>Next</Link>
          )}
        </nav>
      </div>
    </WorkspaceShell>
  );
}
