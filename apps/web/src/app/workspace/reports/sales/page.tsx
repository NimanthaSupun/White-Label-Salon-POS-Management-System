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
type Common = {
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
};
type Audit = Common & {
  audit: "voids" | "discounts";
  count: number;
  total: string;
  items: {
    saleId: string;
    receipt: string;
    reversalId: string | null;
    correction: string | null;
    postedAt: string;
    postedBy: string;
    bill: string;
    amount: string;
    actions: {
      scope: string;
      actor: string;
      at: string | null;
      reason: string | null;
      amount: string;
    }[];
  }[];
};
function AuditEntries({ report }: { report: Audit }) {
  const voids = report.audit === "voids";
  return (
    <>
      <div className="fin-grid">
        <article>
          <h3>Matching bills</h3>
          <strong>{report.count}</strong>
        </article>
        <article>
          <h3>{voids ? "Total voided" : "Original discounts"}</h3>
          <strong>{money(report.total)}</strong>
        </article>
      </div>
      <p>
        {voids
          ? "Full voids by correction date. Product refunds and abandoned drafts are excluded."
          : "Discounts by original posting date. Corrected bills stay visible with the original savings."}{" "}
        Each matching bill counts once, including split payments.
      </p>
      {!report.items.length && <p>No matching bills on this page.</p>}
      {report.items.map((item) => {
        const href = "/workspace/checkout/" + item.saleId;
        return (
          <article
            className="border-t py-4 [overflow-wrap:anywhere]"
            key={item.saleId}
          >
            <div className="fin-line">
              <div>
                <Link href={href}>{item.receipt}</Link>{" "}
                {item.correction && (
                  <Link
                    href={
                      href +
                      "/reversals" +
                      (item.reversalId ? "/" + item.reversalId : "")
                    }
                  >
                    {" "}
                    · {item.correction}
                  </Link>
                )}
                <p>
                  Posted {time(item.postedAt)} · {item.postedBy}
                </p>
              </div>
              <div>
                <strong>
                  {voids ? "Voided" : "Discount"} {money(item.amount)}
                </strong>
                <p>Original payable {money(item.bill)}</p>
              </div>
            </div>
            {item.actions.map((action, index) => (
              <div key={index} className="mt-3 border-l-2 pl-3">
                <strong>
                  {action.scope} · {money(action.amount)}
                </strong>
                <p>{action.reason ?? "Reason unavailable"}</p>
                <p>
                  {action.actor}
                  {action.at && " · " + time(action.at)}
                </p>
              </div>
            ))}
          </article>
        );
      })}
    </>
  );
}
type Report = Common & {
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
  for (const key of ["audit", "from", "to", "period", "method", "page", "cutoff"]) {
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
  const data = (await response.json()) as Report | Audit;
  const filters = new URLSearchParams({ from: data.from, to: data.to });
  if (data.method) filters.set("method", data.method);
  const audit = "audit" in data ? data.audit : null;
  const tabLink = (view?: string) => {
    const query = new URLSearchParams(filters);
    if (view) query.set("audit", view);
    else query.delete("audit");
    return path + "?" + query;
  };
  if (audit) filters.set("audit", audit);
  const today = audit ? path + "?audit=" + audit : path;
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
        <nav className="catalog-tabs" aria-label="Sales reports">
          <Link aria-current={!audit ? "page" : undefined} href={tabLink()}>
            Summary
          </Link>
          <Link
            aria-current={audit === "voids" ? "page" : undefined}
            href={tabLink("voids")}
          >
            Voided bills
          </Link>
          <Link
            aria-current={audit === "discounts" ? "page" : undefined}
            href={tabLink("discounts")}
          >
            Discounted bills
          </Link>
        </nav>
        <nav className="fin-row">
          <Link href={today}>Today</Link>
          <Link href={today + (audit ? "&" : "?") + "period=month"}>
            Month to date
          </Link>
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
          {audit && <input type="hidden" name="audit" value={audit} />}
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
        {"audit" in data ? (
          <AuditEntries report={data} />
        ) : (
          <>
            {" "}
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
              Sales use posting dates. Refunds and voids use their correction
              dates. Gross list value includes embedded tax.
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
              Advance shows customer credit applied to sales. See Finance for
              money received or returned. Payments exclude change, expenses,
              supplier payments and drawer transfers. These figures do not
              measure profit.
            </p>
            <h2>Receipts and corrections</h2>
            {data.method && (
              <p>
                Net for {label(data.method)} · {money(data.selectedNet)}. Only
                the list below is filtered.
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
          </>
        )}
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
