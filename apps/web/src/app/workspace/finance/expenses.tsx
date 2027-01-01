import { ReceiptInput } from "./receipt-input";
import Link from "next/link";
import {
  path,
  action,
  Amount,
  Confirm,
  Reason,
  money,
  time,
  label,
  Pages,
} from "./controls";
export type Category = {
  id: string;
  name: string;
  revision: number;
  active: boolean;
};
type Person = { email: string };
export type Expense = {
  id: string;
  revision: number;
  status: string;
  rejection: { reason: string } | null;
  method: string;
  paidOn: string;
  amount: string;
  reference: string | null;
  description: string;
  categoryId: string;
  categoryName: string;
  source: string | null;
  attachment: boolean;
  creator: Person;
  poster: Person | null;
  postedAt: string | null;
  reversal: {
    actor: Person;
    reason: string;
    source: string | null;
    createdAt: string;
  } | null;
};
export type List = {
  items: Expense[];
  page: number;
  hasNext: boolean;
  postedTotal: string;
};
const base = path + "?view=expenses";
export function Categories({ categories }: { categories: Category[] }) {
  return (
    <section className="workspace-panel workspace-editor">
      <h2>Expense categories</h2>
      <form className="fin-row" action={action("category")}>
        <label className="workspace-field">
          New category
          <input name="name" minLength={2} maxLength={80} required />
        </label>
        <button className="workspace-primary">Add category</button>
      </form>
      <p>
        Clear Active to archive a category. Posted expenses keep their original
        names.
      </p>
      {categories.map((c) => (
        <form className="fin-row" key={c.id} action={action("category", c)}>
          <label className="workspace-field">
            Name
            <input
              name="name"
              defaultValue={c.name}
              required
              minLength={2}
              maxLength={80}
            />
          </label>
          <label>
            <input type="checkbox" name="active" defaultChecked={c.active} />{" "}
            Active
          </label>
          <button className="workspace-primary">Save category</button>
        </form>
      ))}
    </section>
  );
}
export function Selects({
  categories,
  filter,
  item,
}: {
  categories: Category[];
  filter?: URLSearchParams;
  item?: Expense;
}) {
  return (
    <>
      <label className="workspace-field">
        Category
        <select
          name="categoryId"
          required={!filter}
          defaultValue={filter?.get("categoryId") ?? item?.categoryId ?? ""}
        >
          <option value="">
            {filter ? "All categories" : "Choose category"}
          </option>
          {categories.map((c) => (
            <option key={c.id} value={c.id} disabled={!filter && !c.active}>
              {c.name}
              {!c.active ? " (archived)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="workspace-field">
        Payment method
        <select
          name="method"
          required={!filter}
          defaultValue={filter?.get("method") ?? item?.method ?? ""}
        >
          <option value="">{filter ? "All methods" : "Choose method"}</option>
          <option value="CASH">Cash</option>
          <option value="CARD">Card</option>
          <option value="BANK_TRANSFER">Bank transfer</option>
        </select>
      </label>
    </>
  );
}
export function Expenses({
  list,
  params,
  categories,
}: {
  list: List;
  params: URLSearchParams;
  categories: Category[];
}) {
  return (
    <section className="workspace-panel workspace-editor">
      <div className="fin-row">
        <h2>Expenses</h2>
        <Link href={base + "&status=PENDING"}>Pending staff expenses</Link>
        <Link href={base + "&id=new"}>New expense</Link>
      </div>
      <form className="fin-row">
        <input type="hidden" name="view" value="expenses" />
        {["from", "to"].map((k) => (
          <label key={k} className="workspace-field">
            Paid {k}
            <input type="date" name={k} defaultValue={params.get(k) ?? ""} />
          </label>
        ))}
        <Selects categories={categories} filter={params} />
        <label className="workspace-field">
          Status
          <select name="status" defaultValue={params.get("status") ?? ""}>
            <option value="">All statuses</option>
            <option value="PENDING">Pending approval</option>
            <option value="REJECTED">Rejected</option>
            <option value="DRAFT">Draft</option>
            <option value="POSTED">Posted</option>
            <option value="REVERSED">Reversed</option>
          </select>
        </label>
        <button className="workspace-primary">Filter</button>
        <Link href={base}>Clear</Link>
      </form>
      <strong>
        Posted excluding reversals · LKR {money(list.postedTotal)}
      </strong>
      {!list.items.length && <p>No expenses match these filters.</p>}
      {list.items.map((e) => (
        <Link key={e.id} className="fin-line" href={base + "&id=" + e.id}>
          <span>
            {e.paidOn} · {e.categoryName} · {e.description}
          </span>
          <strong>
            {label(e.status)} · {label(e.method)} · {money(e.amount)}
          </strong>
        </Link>
      ))}
      <Pages {...list} params={params} view="expenses" />
    </section>
  );
}
export function Detail({
  item: e,
  categories,
  duplicate,
}: {
  item?: Expense;
  categories: Category[];
  duplicate: boolean;
}) {
  const pending = e?.status === "PENDING";
  const draft = !e || e.status === "DRAFT";
  return (
    <>
      <Link href={base}>All expenses</Link>
      {draft && (
        <section className="workspace-panel workspace-editor">
          <h2>{e ? "Edit draft" : "New expense"}</h2>
          {!categories.some((c) => c.active) ? (
            <Link href={path + "?view=categories"}>
              Add or activate a category first
            </Link>
          ) : (
            <form className="workspace-editor" action={action("draft", e)}>
              <div className="fin-grid">
                <Selects categories={categories} item={e} />
                <Amount value={e?.amount} />
                <label className="workspace-field">
                  Paid on
                  <input
                    name="paidOn"
                    type="date"
                    defaultValue={e?.paidOn}
                    required
                  />
                </label>
              </div>
              <label className="workspace-field">
                Description
                <input
                  required
                  minLength={3}
                  maxLength={250}
                  name="description"
                  defaultValue={e?.description}
                />
              </label>
              <label className="workspace-field">
                External reference (optional, omit card numbers)
                <input
                  name="reference"
                  maxLength={80}
                  defaultValue={e?.reference ?? ""}
                />
              </label>
              <button className="workspace-primary">Save draft</button>
            </form>
          )}
        </section>
      )}
      {e && (
        <section className="workspace-panel workspace-editor">
          <h2>
            Saved {label(e.status)} · LKR {money(e.amount)}
          </h2>
          <p>
            {e.description} · {e.categoryName} · {e.paidOn} · {label(e.method)}{" "}
            {e.source && label(e.source)} · {e.reference || "No reference"}
          </p>
          <p>
            Created by {e.creator.email}
            {e.postedAt &&
              " · Posted " + time(e.postedAt) + " by " + e.poster?.email}
          </p>
          {e.attachment && (
            <Link href={path + "/receipt/" + e.id} target="_blank">
              View private receipt
            </Link>
          )}
          {draft && (
            <form className="fin-row" action={action("receipt", e)}>
              <label className="workspace-field">
                JPEG or PNG up to 800 KB, 4096 × 4096
                <ReceiptInput />
              </label>
              <button className="workspace-primary">
                {e.attachment ? "Replace" : "Upload"} receipt
              </button>
            </form>
          )}
          {pending && (
            <details>
              <summary>Reject submission</summary>
              <form className="workspace-editor" action={action("reject", e)}>
                <Reason />
                <Confirm title="Share this reason with the submitter and close the request." />
                <button className="workspace-primary">Reject expense</button>
              </form>
            </details>
          )}
          {e.rejection ? (
            <p>Rejected · {e.rejection.reason}</p>
          ) : e.reversal ? (
            <p>
              Reversed {time(e.reversal.createdAt)} by {e.reversal.actor.email}{" "}
              · {e.reversal.reason}{" "}
              {e.reversal.source && label(e.reversal.source)}
            </p>
          ) : (
            <form
              className="workspace-editor"
              action={action(draft || pending ? "post" : "reverse", e)}
            >
              {!draft && !pending && <Reason />}
              {e.method === "CASH" && (
                <label className="workspace-field">
                  {draft || pending ? "Cash paid from" : "Cash returned to"}
                  <select required name="source" defaultValue="">
                    <option value="">Choose cash location</option>
                    <option value="DRAWER">Open drawer (today only)</option>
                    <option value="OUTSIDE">Outside the drawer</option>
                    <option value="UNASSIGNED">
                      Unassigned cash (flag for review)
                    </option>
                  </select>
                </label>
              )}
              {(draft || pending) && duplicate && (
                <label>
                  <input type="checkbox" required name="allowDuplicate" /> I
                  checked the matching reference and this is a separate expense.
                </label>
              )}
              <Confirm
                title={
                  pending
                    ? "I verified this expense and its payment source. Approval posts it once."
                    : draft
                      ? "I paid the saved amount. Posting locks this record."
                      : "Reverse the full amount today. This cannot be undone."
                }
              />
              <button className="workspace-primary">
                {pending
                  ? "Approve and post"
                  : draft
                    ? "Post saved expense"
                    : "Reverse expense"}
              </button>
            </form>
          )}
        </section>
      )}
    </>
  );
}
