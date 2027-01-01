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
import { money, time, label } from "../../finance/controls";
import "../../finance/finance.css";
import "@/features/catalog/catalog.css";

export const instant = false;
export const metadata = { title: "Sales report | Salon POS" };
const path = "/workspace/reports/sales";
const methods = [
  "CASH",
  "CARD",
  "BANK_TRANSFER",
  "ADVANCE",
  "VOUCHER",
  "POINTS",
];
type Report = {
  salon: string | null;
  currency: string;
  timezone: string;
  generatedAt: string;
  cutoff: string;
  from: string;
  to: string;
  method: string | null;
  page: number;
  hasNext: boolean;
  sales: {
    count: number;
    gross: string;
    net: string;
    tax: string;
    discounts: string;
  };
  tenders: {
    method: string;
    collections: string;
    refunds: string;
    voids: string;
    net: string;
  }[];
  selectedNet: string;
  expected: string;
  difference: string;
  items: {
    saleId: string;
    reversalId: string | null;
    kind: string;
    receipt: string;
    amount: string;
    matched: string;
    at: string;
    taxMode: string;
    tax: string;
  }[];
};
export default async function SalesReport({
  searchParams,
}: PageProps<"/workspace/reports/sales">) {
  const req = await readSessionRequest(),
    session = await getStaffSession(req);
  if (session.status === "unavailable")
    return <WorkspaceUnavailable path={path} />;
  if (session.status !== "ready") redirect("/login");
  if (!session.capabilities.includes("finance:manage")) redirect("/workspace");
  const q = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["from", "to", "period", "method", "page", "cutoff"]) {
    const value = q[key];
    if (typeof value === "string" && value) params.set(key, value);
  }
  const response = await sessionApiRequest(`reports/sales?${params}`, req);
  if (response?.status === 401) redirect("/login");
  if (response?.status === 403) redirect("/workspace");
  if (response?.status === 400)
    return (
      <WorkspaceShell section="sales-report" {...session}>
        <h1>Sales report</h1>
        <p role="alert">
          Check the filters. Choose up to 366 days ending today or earlier.
        </p>
        <Link href={path}>Reset filters</Link>
      </WorkspaceShell>
    );
  if (!response?.ok) return <WorkspaceUnavailable path={path} />;
  const data = (await response.json()) as Report;
  const filters = new URLSearchParams({ from: data.from, to: data.to });
  if (data.method) filters.set("method", data.method);
  const pageLink = (n: number) =>
    path +
    "?" +
    filters +
    "&cutoff=" +
    encodeURIComponent(data.cutoff) +
    "&page=" +
    n;
  return (
    <WorkspaceShell section="sales-report" {...session}>
      <div className="workspace-heading">
        <h1>Sales report</h1>
        <p>
          {data.salon} · {data.currency} · {data.timezone}
        </p>
      </div>
      <section className="workspace-panel workspace-editor finance">
        <nav className="fin-row">
          <Link href={path}>Today</Link>
          <Link href={path + "?period=month"}>Month to date</Link>
          <Link href={path + "?" + filters}>Refresh totals</Link>
        </nav>
        <div className="fin-row">
          {(["pdf", "xlsx"] as const).map((format) => (
            <form
              key={format}
              method="post"
              action={
                path +
                "/export?" +
                filters +
                "&cutoff=" +
                encodeURIComponent(data.cutoff) +
                "&format=" +
                format
              }
            >
              <button className="workspace-primary">
                Download {format === "pdf" ? "PDF" : "Excel"}
              </button>
            </form>
          ))}
        </div>
        <p>
          Downloads include all matching pages, up to 2,000 entries. Apply
          filter changes before downloading.
        </p>
        <form className="fin-row" action={path}>
          <label className="workspace-field">
            From
            <input type="date" name="from" required defaultValue={data.from} />
          </label>
          <label className="workspace-field">
            Through
            <input type="date" name="to" required defaultValue={data.to} />
          </label>
          <label className="workspace-field">
            Receipt filter
            <select name="method" defaultValue={data.method ?? ""}>
              <option value="">All methods</option>
              {methods.map((m) => (
                <option key={m} value={m}>
                  {label(m)}
                </option>
              ))}
            </select>
          </label>
          <button className="workspace-primary">Apply filters</button>
        </form>
        <p>
          {data.from} – {data.to} · Cutoff {time(data.cutoff)} · Generated{" "}
          {time(data.generatedAt)}
        </p>
        <h2>All methods · {data.sales.count} posted receipts</h2>
        <div className="fin-grid">
          {[
            ["Gross list value", data.sales.gross],
            ["Discounts", data.sales.discounts],
            ["Net tax", data.sales.tax],
            ["Net sales excluding tax", data.sales.net],
          ].map(([title, value]) => (
            <article key={title}>
              <h3>{title}</h3>
              <strong>{money(value)}</strong>
            </article>
          ))}
        </div>
        <p>
          Sales use posting dates. Refunds and voids use their correction dates.
          Gross list value includes embedded tax.
        </p>
        <h2>Payment reconciliation</h2>
        <div className="fin-grid">
          {data.tenders.map((t) => (
            <article key={t.method}>
              <h3>{label(t.method)}</h3>
              <p>
                {["ADVANCE", "POINTS", "VOUCHER"].includes(t.method)
                  ? "Applied"
                  : "Collected"}{" "}
                {money(t.collections)}
              </p>
              <p>Refunds {money(t.refunds)}</p>
              <p>Voids {money(t.voids)}</p>
              <strong>Net {money(t.net)}</strong>
            </article>
          ))}
        </div>
        <p
          className={
            data.difference === "0.00"
              ? "workspace-notice"
              : "workspace-notice workspace-error"
          }
        >
          Net sales plus tax {money(data.expected)} · Payment difference{" "}
          {money(data.difference)}
        </p>
        <p>
          Advance shows customer credit applied to sales. See Finance for money
          received or returned. Payments exclude change, expenses, supplier
          payments and drawer transfers. These figures do not measure profit.
        </p>
        <h2>Receipts and corrections</h2>
        {data.method && (
          <p>
            Net for {label(data.method)} · {money(data.selectedNet)}. Only the
            list below is filtered.
          </p>
        )}
        {!data.items.length && <p>No matching entries on this page.</p>}
        {data.items.map((row) => (
          <article key={row.reversalId ?? row.saleId} className="fin-line">
            <div>
              <Link
                href={
                  "/workspace/checkout/" +
                  row.saleId +
                  (row.reversalId ? "/reversals/" + row.reversalId : "")
                }
              >
                {row.receipt} · {label(row.kind)}
              </Link>
              <p>{time(row.at)}</p>
            </div>
            <div>
              <strong>Full amount {money(row.amount)}</strong>
              {data.method && (
                <p>
                  {label(data.method)} · {money(row.matched)}
                </p>
              )}
              <p>
                Tax {money(row.tax)} · {label(row.taxMode)}
              </p>
            </div>
          </article>
        ))}
        <nav className="fin-row" aria-label="Report pages">
          {data.page > 1 && (
            <Link href={pageLink(data.page - 1)}>Previous</Link>
          )}{" "}
          Page {data.page}{" "}
          {data.hasNext && <Link href={pageLink(data.page + 1)}>Next</Link>}
        </nav>
      </section>
    </WorkspaceShell>
  );
}
