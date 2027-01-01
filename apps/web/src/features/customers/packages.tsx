import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sessionApiRequest } from "@/features/auth/session";
import { customerAccess, readCustomers } from "./customer-access";
import { customersPath, customerIdPattern } from "./customers";

type Plan = {
  id: string;
  kind: string;
  name: string;
  serviceName: string;
  paid: number;
  bonus: number;
  days: number;
  cost: string;
};
type Book = {
  available: string;
  services: { id: string; name: string; basePrice: string }[];
  plans: Plan[];
  passes: {
    id: string;
    plan: Plan;
    issuedAt: string;
    expires: string;
    status: string;
    used: number;
    left: number;
    reserved: string;
    history: {
      saleId: string;
      postedAt: string;
      voided: boolean;
      bonus: boolean;
      amount: string;
    }[];
  }[];
};
type Command =
  | { operation: "publish" }
  | { operation: "issue"; planId: string }
  | { operation: "cancel"; passId: string };
async function save(
  id: string,
  requestId: string,
  cmd: Command,
  form: FormData,
) {
  "use server";
  const access = await customerAccess();
  if (
    !customerIdPattern.test(id) ||
    !access?.request.origin ||
    !access.session.capabilities.includes("finance:manage")
  )
    redirect(customersPath);
  const path = customersPath + "/" + id;
  const [serviceId, price] = String(form.get("service")).split(":");
  const fields =
    cmd.operation === "publish"
      ? {
          serviceId,
          price,
          name: form.get("name"),
          kind: form.get("kind"),
          paid: Number(form.get("paid")),
          bonus: Number(form.get("bonus")),
          days: Number(form.get("days")),
        }
      : cmd.operation === "cancel"
        ? { reason: form.get("reason") }
        : {};
  const response = await sessionApiRequest(
    `customers/${id}/packages`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        ...cmd,
        ...fields,
        requestId,
        confirmed: form.has("confirmed"),
      }),
    },
  );
  revalidatePath(path);
  redirect(
    path +
      "?packages=1&result=" +
      (response?.ok
        ? cmd.operation
        : response?.status === 400
          ? "invalid"
          : "check"),
  );
}
const messages = new Map([
  ["publish", "Offer published."],
  ["issue", "Prepaid sessions issued."],
  ["cancel", "Pass cancelled. Unused paid credit is available again."],
  ["invalid", "Review the offer terms and confirmation."],
  ["check", "Check the session history and available funds before retrying."],
]);
function Confirm({ children }: { children: string }) {
  return (
    <label className="care-consent">
      <input type="checkbox" name="confirmed" required />
      {children}
    </label>
  );
}
const local = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Colombo",
  dateStyle: "medium",
  timeStyle: "short",
});
export async function Packages({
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
  const response = await readCustomers<Book>(
    `customers/${id}/packages`,
    access.request,
  );
  if (response.status !== "ready")
    return (
      <p role="alert">
        Couldn’t load packages. <Link href={path}>Customer profile</Link>
      </p>
    );
  const { services, available, plans, passes } = response.data;
  const notice = messages.get(result ?? "");
  return (
    <div className="customer-profile">
      <nav className="customer-pagination">
        <Link href={path} className="customer-link">
          ← Customer profile
        </Link>
        <Link href={path + "?advances=1"} className="customer-link">
          Customer advances
        </Link>
      </nav>
      {notice && (
        <p role="status" className="workspace-notice">
          {notice}
        </p>
      )}
      <section className="workspace-panel workspace-editor">
        <h2>Available credit · LKR {available}</h2>
        <p>
          Record payment in Customer advances before issuing a pass. Paid
          sessions are used first. Memberships run for a fixed term without
          automatic renewal.
        </p>
      </section>
      <h2>Customer passes</h2>
      {!passes.length && <p>No packages or memberships yet.</p>}
      {passes.map((p) => (
        <article key={p.id} className="workspace-panel workspace-editor">
          <h3>
            {p.plan.name} · {p.status}
          </h3>
          <p>
            {p.plan.kind} · {p.plan.serviceName} · Issued{" "}
            {local.format(new Date(p.issuedAt))} · Valid through {p.expires}
          </p>
          <strong>
            {p.used} redeemed · {p.left} remaining ·{" "}
            {p.plan.paid + p.plan.bonus} included
          </strong>
          <p>
            {p.plan.paid} paid + {p.plan.bonus} complimentary · LKR {p.reserved}{" "}
            reserved
          </p>
          {p.history.map((h) => (
            <Link
              key={h.saleId}
              href={"/workspace/checkout/" + h.saleId}
              className="customer-link"
            >
              {local.format(new Date(h.postedAt))} ·{" "}
              {h.bonus ? "Complimentary" : "LKR " + h.amount}
              {h.voided ? " · Voided" : ""}
            </Link>
          ))}
          {p.left > 0 && (
            <details>
              <summary>Cancel pass</summary>
              <form
                className="care-fields"
                action={save.bind(null, id, randomUUID(), {
                  operation: "cancel",
                  passId: p.id,
                })}
              >
                <label className="workspace-field">
                  Reason
                  <input name="reason" required minLength={3} maxLength={200} />
                </label>
                <Confirm>
                  Release unused paid value to customer credit and end all
                  remaining sessions.
                </Confirm>
                <button className="workspace-primary">
                  Confirm cancellation
                </button>
              </form>
            </details>
          )}
        </article>
      ))}
      {!archived && (
        <>
          <section className="workspace-panel workspace-editor">
            <h2>Issue a pass</h2>
            {!plans.length && <p>Publish an offer below to get started.</p>}
            {plans.map((plan) => (
              <form
                key={plan.id}
                className="advance-entry"
                action={save.bind(null, id, randomUUID(), {
                  operation: "issue",
                  planId: plan.id,
                })}
              >
                <strong>
                  {plan.name} · LKR {plan.cost}
                </strong>
                <p>
                  {plan.kind} · {plan.serviceName} · {plan.paid} paid +{" "}
                  {plan.bonus} complimentary · {plan.days} days including today
                </p>
                <Confirm>
                  Reserve the displayed amount from this customer’s credit.
                </Confirm>
                <button className="workspace-primary">Issue pass</button>
              </form>
            ))}
          </section>
          <details className="workspace-panel">
            <summary>Create a salon offer</summary>
            {!services.length ? (
              <p>Add a fixed-price service first.</p>
            ) : (
              <form
                className="care-fields"
                action={save.bind(null, id, randomUUID(), {
                  operation: "publish",
                })}
              >
                <label className="workspace-field">
                  Offer name
                  <input name="name" required minLength={3} maxLength={100} />
                </label>
                <label className="workspace-field">
                  Type
                  <select name="kind">
                    <option value="PACKAGE">Package</option>
                    <option value="MEMBERSHIP">Membership</option>
                  </select>
                </label>
                <label className="workspace-field">
                  Service and credit per paid session
                  <select name="service" required>
                    {services.map((s) => (
                      <option key={s.id} value={s.id + ":" + s.basePrice}>
                        {s.name} · LKR {s.basePrice}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="customer-fields">
                  <label className="workspace-field">
                    Paid sessions
                    <input
                      type="number"
                      name="paid"
                      min={1}
                      max={500}
                      defaultValue={5}
                      required
                    />
                  </label>
                  <label className="workspace-field">
                    Complimentary sessions
                    <input
                      type="number"
                      name="bonus"
                      min={0}
                      max={500}
                      defaultValue={1}
                      required
                    />
                  </label>
                  <label className="workspace-field">
                    Valid days
                    <input
                      type="number"
                      name="days"
                      min={1}
                      max={3650}
                      defaultValue={90}
                      required
                    />
                  </label>
                </div>
                <p>
                  Each paid session covers up to the listed price. Price
                  increases and added tax are due at checkout. Unused
                  differences become customer credit.
                </p>
                <Confirm>
                  Publish these terms as a new offer for the salon.
                </Confirm>
                <button className="workspace-primary">Publish offer</button>
              </form>
            )}
          </details>
        </>
      )}
    </div>
  );
}
