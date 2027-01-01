import { randomUUID } from "node:crypto";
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
import { Amount, money, label, Confirm } from "../finance/controls";
import { Selects, type Category } from "../finance/expenses";
import "../finance/finance.css";
const path = "/workspace/expenses";
export const instant = false;
type Data = {
  today: string;
  categories: Pick<Category, "id" | "name">[];
  hasNext: boolean;
  items: {
    id: string;
    paidOn: string;
    description: string;
    categoryName: string;
    amount: string;
    method: string;
    status: string;
    reason: string | null;
    attachment: boolean;
  }[];
};
async function submit(requestId: string, data: FormData) {
  "use server";
  const req = await readSessionRequest(),
    session = await getStaffSession(req);
  if (
    session.status !== "ready" ||
    !session.capabilities.includes("expenses:submit")
  )
    redirect("/workspace");
  if (!data.has("confirmed")) redirect(path + "?result=invalid");
  const body = new FormData();
  body.set("requestId", requestId);
  for (const k of [
    "description",
    "amount",
    "categoryId",
    "method",
    "reference",
    "paidOn",
  ])
    body.set(k, String(data.get(k) ?? ""));
  const file = data.get("receipt");
  if (file instanceof File && file.size) {
    if (file.size > 819200) redirect(path + "?result=invalid");
    body.set("receipt", file);
  }
  const res = await sessionApiRequest("me/expenses", req, {
    method: "POST",
    csrfToken: session.csrfToken,
    body,
  });
  redirect(
    path +
      "?result=" +
      (res?.ok ? "saved" : res?.status === 400 ? "invalid" : "check"),
  );
}
export default async function Expenses({
  searchParams,
}: PageProps<"/workspace/expenses">) {
  const req = await readSessionRequest(),
    session = await getStaffSession(req);
  if (session.status !== "ready") redirect("/login");
  if (!session.capabilities.includes("expenses:submit")) redirect("/workspace");
  const q = await searchParams,
    page =
      typeof q.page === "string" && /^[1-9]\d{0,5}$/.test(q.page)
        ? Number(q.page)
        : 1;
  const response = await sessionApiRequest(`me/expenses?page=${page}`, req);
  if (!response?.ok) return <WorkspaceUnavailable path="/workspace" />;
  const data = (await response.json()) as Data;
  return (
    <WorkspaceShell section="expenses" {...session}>
      <div className="workspace-heading">
        <div>
          <h1>My expenses</h1>
          <p>Submit a paid operating expense for owner review.</p>
        </div>
      </div>
      <div className="workspace-editor finance">
        {q.result && (
          <p className="workspace-notice" role="status">
            {q.result === "saved"
              ? "Sent for approval."
              : q.result === "invalid"
                ? "Check the amount, date, category and receipt."
                : "Could not confirm submission. Check your history before retrying."}
          </p>
        )}
        {data.categories.length ? (
          <form
            className="workspace-panel workspace-editor"
            action={submit.bind(null, randomUUID())}
          >
            <Selects
              categories={data.categories.map((c) => ({
                ...c,
                active: true,
                revision: 0,
              }))}
            />
            <Amount />
            <label className="workspace-field">
              Paid on
              <input
                type="date"
                name="paidOn"
                required
                max={data.today}
                defaultValue={data.today}
              />
            </label>
            <label className="workspace-field">
              Description
              <input
                name="description"
                minLength={3}
                maxLength={250}
                required
              />
            </label>
            <label className="workspace-field">
              Reference (optional, no card numbers)
              <input name="reference" maxLength={80} />
            </label>
            <label className="workspace-field">
              Optional receipt · JPEG or PNG up to 800 KB
              <input type="file" name="receipt" accept="image/jpeg,image/png" />
            </label>
            <Confirm title="I checked this payment. The owner will review it before posting." />
            <button className="workspace-primary">Submit expense</button>
          </form>
        ) : (
          <p>
            The owner must activate a category before you can submit expenses.
          </p>
        )}
        <section className="workspace-panel workspace-editor">
          <h2>My submissions</h2>
          {!data.items.length && <p>No submissions yet.</p>}
          {data.items.map((e) => (
            <article key={e.id} className="workspace-panel">
              <strong>
                {e.categoryName} · LKR {money(e.amount)} · {label(e.status)}
              </strong>
              <p>
                {e.description} · {e.paidOn} · {label(e.method)}
                {e.attachment ? " · Receipt attached" : ""}
              </p>
              {e.reason && <p>Reason · {e.reason}</p>}
            </article>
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
        </section>
      </div>
    </WorkspaceShell>
  );
}
