import Link from "next/link";
import { readSessionRequest, sessionApiRequest } from "@/features/auth/session";
import { label, money, time } from "./finance/controls";
import { MovementCards, type Report } from "./finance/reports";
import "./finance/finance.css";
import "./dashboard.css";

type Personal = {
  appointments: number;
  services: number;
  commission: string;
  date: string;
};
type Overview = {
  from: string;
  to: string;
  today: string;
  timezone: string;
  sales: {
    count: number;
    gross: string;
    discounts: string;
    net: string;
    tax: string;
  };
  commission: string;
  visits: Record<string, number>;
  lowStock: number;
  leaders: { code: string; name: string; revenue: string }[];
  totals: Report["totals"];
  page: number;
  hasNext: boolean;
  items: {
    saleId: string;
    reversalId: string | null;
    kind: string;
    receipt: string;
    at: string;
    amount: string;
  }[];
};
function Metrics({ values }: { values: Record<string, string | number> }) {
  return (
    <dl className="overview-values">
      {Object.entries(values).map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
function MyDay({ data }: { data: Personal }) {
  return (
    <section className="finance workspace-panel workspace-editor">
      <h2>My day · {data.date}</h2>
      <Metrics
        values={{
          Appointments: data.appointments,
          Services: data.services,
          "Commission (LKR)": money(data.commission),
        }}
      />
      <p>
        Counts exclude cancelled appointments. Earnings include today’s
        corrections.
      </p>
      <nav className="fin-row">
        <Link href="/workspace/appointments">My calendar</Link>
        <Link
          href={"/workspace/commissions?from=" + data.date + "&to=" + data.date}
        >
          My earnings
        </Link>
      </nav>
    </section>
  );
}
function Owner({ data, method }: { data: Overview; method: string }) {
  const { from, to, today, sales, page } = data;
  const range = new URLSearchParams({ from, to });
  function target(n: number) {
    const q = new URLSearchParams(range);
    q.set("page", String(n));
    if (method) q.set("method", method);
    return "/workspace?" + q + "#receipts";
  }
  return (
    <div className="finance workspace-editor">
      <section className="workspace-panel workspace-editor">
        <div className="fin-row">
          <h2>Sales overview · LKR</h2>
          <Link href="/workspace">Today</Link>
          <Link href="/workspace?period=month">Month to date</Link>
        </div>
        <form className="fin-row" key={from + to + method}>
          <label className="workspace-field">
            From
            <input
              type="date"
              required
              name="from"
              max={today}
              defaultValue={from}
            />
          </label>
          <label className="workspace-field">
            To
            <input
              type="date"
              required
              name="to"
              max={today}
              defaultValue={to}
            />
          </label>
          <label className="workspace-field">
            Receipt list only
            <select name="method" defaultValue={method}>
              <option value="">All methods</option>
              <option value="CASH">Cash</option>
              <option value="CARD">Card</option>
              <option value="BANK_TRANSFER">Bank transfer</option>
            </select>
          </label>
          <button className="workspace-primary">Apply</button>
        </form>
        <p>
          {from === to ? from : from + " – " + to} · {data.timezone}
        </p>
        <Metrics
          values={{
            "Net sales": money(sales.net),
            "Gross at list price": money(sales.gross),
            Discounts: money(sales.discounts),
            "Net tax": money(sales.tax),
            "Posted receipts": sales.count,
            "Commission earned": money(data.commission),
          }}
        />
        <p>
          Gross and discounts cover original sales. Net sales exclude tax and
          deduct voids and refunds on their correction dates.
        </p>
        <nav className="fin-row">
          <Link href={"/workspace/commissions?" + range}>
            Commission details
          </Link>
          <Link href={"/workspace/finance?view=expenses&" + range}>
            Expenses
          </Link>
        </nav>
      </section>
      <section className="workspace-panel workspace-editor">
        <h2>Payments and cash flow · LKR</h2>
        <p>
          Collections less refunds, voids and paid expenses, plus expense
          reversals. This excludes drawer transfers and does not measure profit.
        </p>
        <MovementCards totals={data.totals} />
        <Link href={"/workspace/finance?date=" + to}>Reconcile {to}</Link>
      </section>
      <div className="overview-pair">
        <section className="workspace-panel">
          <h2>Visits</h2>
          {["BOOKED", "ARRIVED", "IN_SERVICE", "COMPLETED", "CANCELLED"].map(
            (status) => (
              <div className="fin-line" key={status}>
                <span>{label(status)}</span>
                <strong>{data.visits[status] ?? 0}</strong>
              </div>
            ),
          )}
        </section>
        <section className="workspace-panel">
          <h2>Top service revenue</h2>
          <p>
            By stylist, after discounts and corrections, excluding tax. Ties use
            employee code.
          </p>
          {!data.leaders.length && (
            <p>No attributed services for these dates.</p>
          )}
          {data.leaders.map((row) => (
            <div className="fin-line" key={row.code}>
              <span>
                {row.name} · {row.code}
              </span>
              <strong>{money(row.revenue)}</strong>
            </div>
          ))}
        </section>
      </div>
      <Link className="workspace-panel" href="/workspace/stock/low-stock">
        Current stock alerts · {data.lowStock} products at or below reorder
        level
      </Link>
      <section className="workspace-panel workspace-editor" id="receipts">
        <h2>Receipts and corrections</h2>
        <p>
          {method
            ? label(method) +
              " · Full amounts include other methods on split payments."
            : "All payment methods · Full amounts include tax."}
        </p>
        {!data.items.length && <p>No matching transactions.</p>}
        {data.items.map((row) => (
          <Link
            className="fin-line"
            key={row.reversalId ?? row.saleId}
            href={
              "/workspace/checkout/" +
              row.saleId +
              (row.reversalId ? "/reversals/" + row.reversalId : "")
            }
          >
            <span>
              {row.receipt} · {label(row.kind)} · {time(row.at)}
            </span>
            <strong>{money(row.amount)}</strong>
          </Link>
        ))}
        <nav className="fin-row" aria-label="Receipt pages">
          {page > 1 && <Link href={target(page - 1)}>Previous</Link>}Page {page}
          {data.hasNext && <Link href={target(page + 1)}>Next</Link>}
        </nav>
      </section>
    </div>
  );
}
export async function Dashboard({
  owner,
  query,
}: {
  owner: boolean;
  query: Awaited<PageProps<"/workspace">["searchParams"]>;
}) {
  const params = new URLSearchParams();
  for (const key of ["from", "to", "method", "page", "period"]) {
    const value = query[key];
    if (typeof value === "string" && value) params.set(key, value);
  }
  const response = await sessionApiRequest(
    owner ? `dashboard?${params}` : "me/dashboard",
    await readSessionRequest(),
  );
  if (!response?.ok)
    return (
      <p role="alert" className="workspace-notice">
        {response?.status === 400
          ? "Choose valid dates up to today, at most 366 days apart including both dates."
          : response?.status === 403
            ? "Ask the owner to check your active staff profile."
            : "The overview is temporarily unavailable."}{" "}
        <Link href="/workspace">Reload today</Link>
      </p>
    );
  return owner ? (
    <Owner data={await response.json()} method={params.get("method") ?? ""} />
  ) : (
    <MyDay data={await response.json()} />
  );
}
