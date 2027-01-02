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
import {
  Rules,
  path,
  money,
  rateLabel,
  time,
  type Rule,
  type Schedule,
} from "./rules";
import "@/features/catalog/catalog.css";
import "./commissions.css";

export const instant = false;
export const metadata = { title: "Commissions | Salon POS" };
type Income = {
  from: string;
  to: string;
  earnings: {
    service: string;
    retail: string;
    corrections: string;
    net: string;
  };
};
type Report = Income & {
  cutoff: string;
  exceptions: number;
  page: number;
  hasNext: boolean;
  staff: { id: string; displayName: string; employeeCode: string }[];
  items: {
    id: string;
    staffName: string | null;
    item: string;
    channel: string;
    decision: string;
    correction?: string;
    quantity: string;
    basis: string;
    amount: string;
    occurredAt: string;
    rule: Rule | null;
    saleId: string;
    receipt: string;
    reversalId?: string;
  }[];
};
function Earnings({
  data,
  staffId,
}: {
  data: Income | Report;
  staffId: string;
}) {
  const report = "items" in data ? data : null;
  const filters = new URLSearchParams({
    from: data.from,
    to: data.to,
    ...(staffId ? { staffId } : {}),
    ...(report ? { cutoff: report.cutoff } : {}),
  });
  const link = (page: number) => path + "?" + filters + "&page=" + page;
  return (
    <>
      <form className="commission-filters" method="get" action={path}>
        <label className="workspace-field">
          From
          <input type="date" required name="from" defaultValue={data.from} />
        </label>
        <label className="workspace-field">
          Through
          <input type="date" required name="to" defaultValue={data.to} />
        </label>
        {report && (
          <label className="workspace-field">
            Staff
            <select name="staffId" defaultValue={staffId}>
              <option value="">All staff</option>
              {report.staff.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.displayName} · {s.employeeCode}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="workspace-primary">Show earnings</button>
      </form>
      <dl className="commission-totals">
        <div>
          <dt>Services</dt>
          <dd>{money(data.earnings.service)}</dd>
        </div>
        <div>
          <dt>Retail</dt>
          <dd>{money(data.earnings.retail)}</dd>
        </div>
        <div>
          <dt>Corrections</dt>
          <dd>{money(data.earnings.corrections)}</dd>
        </div>
        <div>
          <dt>Net commission</dt>
          <dd>{money(data.earnings.net)}</dd>
        </div>
      </dl>
      <p>
        Commission is earned when a sale posts. Corrections count on the day of
        the void or refund. All dates use Sri Lanka time.
      </p>
      {report && (
        <section className="workspace-panel workspace-editor">
          <h2>Commission history</h2>
          <p>
            Through {time.format(new Date(report.cutoff))} · Downloads include
            all matching pages up to 2,000 entries. Select Show earnings to
            refresh.
          </p>
          <div className="flex flex-wrap gap-3">
            {(["pdf", "xlsx"] as const).map((format) => (
              <form
                key={format}
                method="post"
                action={path + "/export?" + filters + "&format=" + format}
              >
                <button className="workspace-primary">
                  Download {format === "pdf" ? "PDF" : "Excel"}
                </button>
              </form>
            ))}
          </div>
          {report.exceptions > 0 && (
            <p className="workspace-notice">
              {report.exceptions} sale lines earned no commission because a
              staff member or rule was missing.
            </p>
          )}
          {!report.items.length && <p>No entries for this selection.</p>}
          {report.items.map((e) => (
            <article key={e.id} className="commission-row">
              <div className="commission-heading">
                <strong>
                  {e.staffName ?? "Unassigned"} · {e.item} × {e.quantity}
                </strong>
                <strong>{money(e.amount)}</strong>
              </div>
              <span>
                {e.channel === "SERVICE" ? "Service" : "Retail"} · Eligible
                amount {money(e.basis)}
              </span>
              <span>
                {e.rule
                  ? e.rule.label + " · " + rateLabel(e.rule)
                  : e.staffName
                    ? "No matching rule"
                    : "No seller assigned"}
              </span>
              <div className="commission-heading">
                <time dateTime={e.occurredAt}>
                  {time.format(new Date(e.occurredAt))}
                </time>
                <Link
                  className="catalog-link"
                  href={
                    e.reversalId
                      ? `/workspace/checkout/${e.saleId}/reversals/${e.reversalId}`
                      : `/workspace/checkout/${e.saleId}`
                  }
                >
                  {e.correction ? e.correction + " · " : ""}
                  {e.receipt}
                </Link>
              </div>
            </article>
          ))}
          <nav
            className="catalog-pagination"
            aria-label="Commission history pages"
          >
            {report.page > 1 && (
              <Link className="catalog-link" href={link(report.page - 1)}>
                Newer
              </Link>
            )}
            {report.hasNext && (
              <Link className="catalog-link" href={link(report.page + 1)}>
                Older
              </Link>
            )}
          </nav>
        </section>
      )}
    </>
  );
}

export default async function Commissions({
  searchParams,
}: PageProps<"/workspace/commissions">) {
  const [request, query] = await Promise.all([
    readSessionRequest(),
    searchParams,
  ]);
  const session = await getStaffSession(request);
  if (session.status === "unavailable")
    return <WorkspaceUnavailable path={path} />;
  if (session.status !== "ready") redirect("/login");
  const owner = session.capabilities.includes("commissions:manage");
  if (!owner && !session.capabilities.includes("commissions:own"))
    redirect("/workspace");
  const view =
    owner && (query.view === "SERVICE" || query.view === "RETAIL")
      ? query.view
      : null;
  const params = new URLSearchParams();
  for (const key of owner
    ? ["from", "to", "staffId", "page", "cutoff"]
    : ["from", "to"]) {
    const value = query[key];
    if (value && typeof value === "string") params.set(key, value);
  }
  const response = await sessionApiRequest(
    view
      ? "commissions/rules"
      : owner
        ? `commissions/report?${params}`
        : `me/commissions?${params}`,
    request,
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (!response || response.status >= 500)
    return <WorkspaceUnavailable path={path} />;
  const data: unknown = response.ok ? await response.json() : null;
  return (
    <WorkspaceShell section="commissions" {...session}>
      <div className="workspace-heading">
        <h1>{owner ? "Commissions" : "My earnings"}</h1>
        {!owner && <p>Your commission totals before payroll settlement.</p>}
      </div>
      {owner && (
        <nav className="catalog-tabs" aria-label="Commissions">
          <Link href={path} aria-current={!view ? "page" : undefined}>
            Earnings report
          </Link>
          <Link
            href={path + "?view=SERVICE"}
            aria-current={view === "SERVICE" ? "page" : undefined}
          >
            Service rules
          </Link>
          <Link
            href={path + "?view=RETAIL"}
            aria-current={view === "RETAIL" ? "page" : undefined}
          >
            Retail rules
          </Link>
        </nav>
      )}
      <div className="commission-content">
        {response.status === 403 ? (
          <p className="workspace-notice" role="alert">
            Ask the owner to check your account and active staff profile.
          </p>
        ) : !data ? (
          <p role="alert">
            Check the selected dates and staff.{" "}
            <Link className="catalog-link" href={path}>
              Reset filters
            </Link>
          </p>
        ) : view ? (
          <Rules channel={view} data={data as Schedule} result={query.result} />
        ) : (
          <Earnings
            data={data as Income | Report}
            staffId={params.get("staffId") ?? ""}
          />
        )}
      </div>
    </WorkspaceShell>
  );
}
