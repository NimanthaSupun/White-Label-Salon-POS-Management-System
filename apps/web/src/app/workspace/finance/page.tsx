import { EntryAccess, type Account } from "./entry-access";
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
import { path } from "./controls";
import {
  Categories,
  Expenses,
  Detail,
  type Expense,
  type List,
  type Category,
} from "./expenses";
import {
  Daily,
  Drawers,
  Session,
  type Report,
  type History,
  type Drawer,
} from "./reports";
import "@/features/catalog/catalog.css";
import "./finance.css";

export const instant = false;
export const metadata = { title: "Finance | Salon POS" };
const tabs = {
  daily: "Daily report",
  expenses: "Expenses",
  categories: "Categories",
  access: "Expense permissions",
  drawer: "Cash drawer",
};
const messages = new Map(
  Object.entries({
    saved: "Saved.",
    stale: "This record changed. Review the latest values before trying again.",
    unknown: "Could not confirm the result. Check the record before retrying.",
    image: "Choose a valid JPEG or PNG up to 800 KB and 4096 × 4096 pixels.",
    drawer: "Use an open drawer for today’s cash only.",
    reference:
      "Another posted expense has this payment method and reference. Review it before posting.",
    duplicate: "This entry already exists.",
    open: "A drawer is already open.",
    invalid: "Check the amount, date and active category. Omit card numbers.",
  }),
);
export default async function Finance({
  searchParams,
}: PageProps<"/workspace/finance">) {
  const req = await readSessionRequest(),
    session = await getStaffSession(req);
  if (session.status === "unavailable")
    return <WorkspaceUnavailable path={path} />;
  if (session.status !== "ready") redirect("/login");
  if (!session.capabilities.includes("finance:manage")) redirect("/workspace");
  const q = await searchParams;
  const view =
    q.view === "access" ||
    q.view === "expenses" ||
    q.view === "categories" ||
    q.view === "drawer"
      ? q.view
      : "daily";
  const id = typeof q.id === "string" ? q.id : "",
    result = typeof q.result === "string" ? q.result : "";
  if (
    id &&
    !/^[a-f0-9-]{36}$/.test(id) &&
    !(view === "expenses" && id === "new")
  )
    redirect(path);
  const params = new URLSearchParams();
  for (const k of view === "daily"
    ? ["date"]
    : view === "expenses"
      ? ["page", "from", "to", "method", "categoryId", "status"]
      : ["page"]) {
    const v = q[k];
    if (v && typeof v === "string") params.set(k, v);
  }
  const [response, cats] = await Promise.all([
    sessionApiRequest(
      view === "access"
        ? "expense-entry"
        : view === "daily"
          ? `reconciliation/daily?${params}`
          : view === "drawer"
            ? id
              ? `cash-sessions/${id}`
              : `cash-sessions?${params}`
            : view === "categories" || id === "new"
              ? "expense-categories"
              : id
                ? `expenses/${id}`
                : `expenses?${params}`,
      req,
    ),
    view === "expenses" && id !== "new"
      ? sessionApiRequest("expense-categories", req)
      : undefined,
  ]);
  if (response?.status === 401 || cats?.status === 401) redirect("/login");
  if (
    !response ||
    response.status >= 500 ||
    cats === null ||
    (cats && !cats.ok)
  )
    return <WorkspaceUnavailable path={path} />;
  const data: unknown = response.ok ? await response.json() : null;
  const categories: Category[] = cats
    ? await cats.json()
    : (data as Category[]);
  return (
    <WorkspaceShell section="finance" {...session}>
      <div className="workspace-heading">
        <h1>Finance</h1>
      </div>
      <nav className="catalog-tabs" aria-label="Finance">
        {Object.entries(tabs).map(([key, title]) => (
          <Link
            key={key}
            href={path + "?view=" + key}
            aria-current={view === key ? "page" : undefined}
          >
            {title}
          </Link>
        ))}
      </nav>
      <div
        className="workspace-editor finance"
        key={view + params.toString() + id + result}
      >
        {result && (
          <p className="workspace-notice" role="status">
            {messages.get(result) ?? "Review the current record and try again."}
          </p>
        )}
        {!data ? (
          <p role="alert">
            Check the record or selected dates.{" "}
            <Link href={path + "?view=" + view}>Reset</Link>
          </p>
        ) : view === "access" ? (
          <EntryAccess accounts={data as Account[]} />
        ) : view === "daily" ? (
          <Daily data={data as Report} />
        ) : view === "categories" ? (
          <Categories categories={categories} />
        ) : view === "drawer" ? (
          id ? (
            <Session drawer={data as Drawer} />
          ) : (
            <Drawers data={data as History} params={params} />
          )
        ) : id ? (
          <Detail
            item={id === "new" ? undefined : (data as Expense)}
            categories={categories}
            duplicate={result === "reference"}
          />
        ) : (
          <Expenses
            params={params}
            categories={categories}
            list={data as List}
          />
        )}
      </div>
    </WorkspaceShell>
  );
}
