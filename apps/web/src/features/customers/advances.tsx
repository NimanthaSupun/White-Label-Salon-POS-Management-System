import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sessionApiRequest } from "@/features/auth/session";
import { paymentAmountPattern, tenders } from "@/features/checkout/checkout";
import { customerAccess, readCustomers } from "./customer-access";
import { customersPath, customerIdPattern } from "./customers";

type Ledger = {
  available: string;
  reserved: string;
  page: number;
  hasNext: boolean;
  items: {
    id: string;
    at: string;
    kind: string;
    method: string;
    delta: string;
    reference: string | null;
    reason: string | null;
    saleId: string | null;
  }[];
};
async function record(id: string, requestId: string, form: FormData) {
  "use server";
  const access = await customerAccess();
  if (
    !access?.request.origin ||
    !customerIdPattern.test(id) ||
    !access.session.capabilities.includes("finance:manage")
  )
    redirect(customersPath);
  const path = customersPath + "/" + id;
  const response = await sessionApiRequest(
    `customers/${id}/advances`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        requestId,
        kind: form.get("kind"),
        method: form.get("method"),
        reference: form.get("reference") || undefined,
        amount: form.get("amount"),
        reason: form.get("reason"),
        confirmed: form.has("confirmed"),
      }),
    },
  );
  revalidatePath(path);
  const result = response?.ok
    ? "saved"
    : response?.status === 409
      ? "conflict"
      : response?.status === 400
        ? "fields"
        : "unknown";
  redirect(path + "?advances=1&result=" + result);
}
const messages = new Map([
  ["saved", "Advance transaction recorded."],
  ["conflict", "Balance or request changed. Check the ledger before retrying."],
  ["fields", "Check the amount, method, reference and confirmation."],
  [
    "unknown",
    "Could not confirm the transaction. Check history before recording another payment.",
  ],
]);
export async function Advances({
  id,
  access,
  page,
  result,
  archived,
}: {
  id: string;
  access: NonNullable<Awaited<ReturnType<typeof customerAccess>>>;
  page: string;
  result?: string;
  archived: boolean;
}) {
  const path = customersPath + "/" + id;
  const response = await readCustomers<Ledger>(
    `customers/${id}/advances?page=${/^[1-9]\d{0,5}$/.test(page) ? page : "1"}`,
    access.request,
  );
  if (response.status !== "ready")
    return (
      <p role="alert">
        Advance ledger unavailable. <Link href={path}>Customer profile</Link>
      </p>
    );
  const data = response.data;
  const notice = messages.get(result ?? "");
  return (
    <div className="customer-profile">
      <Link className="customer-link" href={path}>
        ← Customer profile
      </Link>
      {notice && (
        <p role="status" className="workspace-notice">
          {notice}
        </p>
      )}
      <section className="workspace-panel workspace-editor">
        <h2>Available advance · LKR {data.available}</h2>
        {data.reserved !== "0.00" && (
          <Link href={path + "?packages=1"} className="customer-link">
            LKR {data.reserved} reserved for prepaid sessions
          </Link>
        )}
        <p>
          Credit belongs to this customer across all bookings. Apply it at
          checkout. Record a payout only after returning unused money.
        </p>
        {(!archived || data.available !== "0.00") && (
          <form
            className="care-fields"
            action={record.bind(null, id, randomUUID())}
            autoComplete="off"
          >
            <div className="customer-fields">
              <label className="workspace-field">
                Transaction
                <select name="kind" required defaultValue="">
                  <option value="" disabled>
                    Choose transaction
                  </option>
                  {!archived && (
                    <option value="RECEIVE">Receive advance</option>
                  )}
                  {data.available !== "0.00" && (
                    <option value="PAYOUT">Return unused credit</option>
                  )}
                </select>
              </label>
              <label className="workspace-field">
                Amount (LKR)
                <input
                  name="amount"
                  required
                  inputMode="decimal"
                  pattern={paymentAmountPattern}
                />
              </label>
              <label className="workspace-field">
                Payment method
                <select name="method">
                  {tenders.map((t) => (
                    <option key={t.method} value={t.method}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="workspace-field">
                Card or bank reference only
                <input
                  name="reference"
                  maxLength={40}
                  placeholder="Never enter a card number"
                />
              </label>
            </div>
            <label className="workspace-field">
              Reason or booking reference
              <input name="reason" required minLength={3} maxLength={200} />
            </label>
            <label className="care-consent">
              <input type="checkbox" name="confirmed" required />I verified the
              customer, direction and actual money received or returned.
            </label>
            <button className="workspace-primary" type="submit">
              Record transaction
            </button>
          </form>
        )}
      </section>
      <section className="workspace-panel workspace-editor">
        <h2>Advance history</h2>
        {!data.items.length && <p>No entries on this page.</p>}
        {data.items.map((item) => (
          <article className="advance-entry" key={item.id}>
            <strong>
              {item.kind} · LKR {item.delta}
            </strong>
            <p>
              {new Date(item.at).toLocaleString("en-GB", {
                timeZone: "Asia/Colombo",
              })}{" "}
              · {item.method.replaceAll("_", " ")} {item.reference}
            </p>
            {item.saleId ? (
              <Link
                href={"/workspace/checkout/" + item.saleId}
                className="customer-link"
              >
                View receipt
              </Link>
            ) : (
              <p>{item.reason}</p>
            )}
          </article>
        ))}
        <nav className="customer-pagination">
          {data.page > 1 && (
            <Link href={path + "?advances=" + (data.page - 1)}>Newer</Link>
          )}
          {data.hasNext && (
            <Link href={path + "?advances=" + (data.page + 1)}>Older</Link>
          )}
        </nav>
      </section>
    </div>
  );
}
