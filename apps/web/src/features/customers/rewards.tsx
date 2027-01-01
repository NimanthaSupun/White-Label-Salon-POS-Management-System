import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sessionApiRequest } from "@/features/auth/session";
import { customerAccess, readCustomers } from "./customer-access";
import { customersPath, customerIdPattern } from "./customers";
import { IssueVoucher } from "./issue-voucher";

type History = {
  threshold: string;
  points: string;
  available: string;
  today: string;
  vouchers: {
    id: string;
    suffix: string;
    amount: string;
    remaining: string;
    expires: string;
    cancelled: boolean;
  }[];
  entries: {
    saleId: string;
    postedAt: string;
    original: string;
    earned: string;
    spent: string;
  }[];
};

async function submit(id: string, data: object) {
  const access = await customerAccess();
  if (
    !customerIdPattern.test(id) ||
    !access?.request.origin ||
    !access.session.capabilities.includes("finance:manage")
  )
    redirect(customersPath);
  return sessionApiRequest(`customers/${id}/rewards`, access.request, {
    method: "POST",
    csrfToken: access.session.csrfToken,
    body: JSON.stringify(data),
  });
}
async function issue(
  id: string,
  requestId: string,
  previous: string,
  form: FormData,
) {
  "use server";
  const response = await submit(id, {
    operation: "issue",
    requestId,
    amount: form.get("amount"),
    expiresOn: form.get("expiresOn"),
    confirmed: form.has("confirmed"),
  });
  const data = response?.ok
    ? ((await response.json().catch(() => null)) as { code?: string } | null)
    : null;
  return data?.code ?? "unknown";
}
async function change(
  id: string,
  requestId: string,
  voucherId: string | null,
  form: FormData,
) {
  "use server";
  const response = await submit(id, {
    requestId,
    confirmed: form.has("confirmed"),
    ...(voucherId
      ? { operation: "cancel", voucherId, reason: form.get("reason") }
      : { operation: "policy", threshold: form.get("threshold") }),
  });
  const path = customersPath + "/" + id;
  revalidatePath(path);
  redirect(path + "?rewards=1&result=" + (response?.ok ? "saved" : "check"));
}

export async function Rewards({
  id,
  access,
  archived,
  result,
}: {
  id: string;
  access: NonNullable<Awaited<ReturnType<typeof customerAccess>>>;
  archived: boolean;
  result?: string;
}) {
  const path = customersPath + "/" + id;
  const response = await readCustomers<History>(
    `customers/${id}/rewards`,
    access.request,
  );
  if (response.status !== "ready")
    return (
      <p role="alert">
        Rewards unavailable. <Link href={path}>Customer profile</Link>
      </p>
    );
  const { vouchers, entries, available, points, threshold, today } =
    response.data;
  return (
    <div className="customer-profile">
      <nav className="customer-pagination">
        <Link className="customer-link" href={path}>
          ← Customer profile
        </Link>
        <Link className="customer-link" href={path + "?advances=1"}>
          Customer advances
        </Link>
      </nav>
      {result && (
        <p role="status" className="workspace-notice">
          {result === "saved"
            ? "Rewards updated."
            : "Review the current balance and details before retrying."}
        </p>
      )}
      <section className="workspace-panel workspace-editor">
        <h2>{points} loyalty points</h2>
        <p>
          100 points = LKR 1.{" "}
          {threshold === "0"
            ? "Earning is off."
            : "Earn one point for every LKR " +
              threshold +
              " of eligible spending."}{" "}
          Refunds adjust previous awards. A negative balance must be earned back
          before redemption.
        </p>
        <details>
          <summary>Salon-wide earning policy</summary>
          <form
            className="care-fields"
            action={change.bind(null, id, randomUUID(), null)}
          >
            <label className="workspace-field">
              LKR per point · enter 0 to pause earning
              <input
                required
                type="number"
                min={0}
                max={999999999}
                name="threshold"
                defaultValue={threshold}
              />
            </label>
            <p>
              Applies to future customer bills after discounts, excluding tax
              and redeemed points. Whole points round down and do not expire.
            </p>
            <label className="care-consent">
              <input type="checkbox" required name="confirmed" />
              Apply to every customer in this salon.
            </label>
            <button className="workspace-primary">Save earning policy</button>
          </form>
        </details>
        <details>
          <summary>Point history · latest 50 receipts</summary>
          {!entries.length && <p>No points activity yet.</p>}
          {entries.map((e) => (
            <article className="advance-entry" key={e.saleId}>
              <Link
                href={"/workspace/checkout/" + e.saleId}
                className="customer-link"
              >
                {new Date(e.postedAt).toLocaleString("en-GB", {
                  timeZone: "Asia/Colombo",
                })}
              </Link>
              <p>
                Earned {e.earned} of {e.original} · Spent {e.spent}
              </p>
            </article>
          ))}
        </details>
      </section>
      {!archived && (
        <section className="workspace-panel workspace-editor">
          <h2>Gift vouchers</h2>
          <p>
            Available advance · LKR {available}. Record payment in Customer
            advances before issuing a voucher.
          </p>
          {available !== "0.00" && (
            <IssueVoucher
              issue={issue.bind(null, id, randomUUID())}
              today={today}
              back={path + "?rewards=1"}
            />
          )}
        </section>
      )}
      <section className="workspace-panel workspace-editor">
        <h2>Issued vouchers</h2>
        {!vouchers.length && <p>No vouchers issued yet.</p>}
        {vouchers.map((v) => (
          <article className="advance-entry" key={v.id}>
            <strong>
              •••• {v.suffix} ·{" "}
              {v.cancelled
                ? "Cancelled"
                : Number(v.remaining) === 0
                  ? "Used"
                  : v.expires < today
                    ? "Expired"
                    : "Active"}
            </strong>
            <p>
              LKR {v.amount} · Valid through {v.expires}
            </p>
            {!v.cancelled && Number(v.remaining) > 0 && (
              <>
                <p>Remaining · LKR {v.remaining}</p>
                <details>
                  <summary>Cancel voucher</summary>
                  <form
                    action={change.bind(null, id, randomUUID(), v.id)}
                    className="care-fields"
                  >
                    <label className="workspace-field">
                      Reason
                      <input
                        name="reason"
                        minLength={3}
                        maxLength={200}
                        required
                      />
                    </label>
                    <label className="care-consent">
                      <input name="confirmed" type="checkbox" required />
                      Disable this code and return unused value to the
                      purchaser’s credit.
                    </label>
                    <button className="workspace-primary">
                      Confirm cancellation
                    </button>
                  </form>
                </details>
              </>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
