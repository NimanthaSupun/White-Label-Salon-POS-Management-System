import Link from "next/link";
import {
  bookingSources,
  type BookingSource,
} from "@/features/appointments/booking";
import {
  statusLabels,
  type AppointmentStatus,
} from "@/features/appointments/calendar";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import { checkoutPath } from "@/features/checkout/checkout";
import { readCustomers } from "./customer-access";
import { customersPath } from "./customers";

type Page<T> = { page: number; hasNext: boolean; items: T[] };
type History = {
  currency: string;
  totalSpent: string;
  saleCount: number;
  sales: Page<{
    id: string;
    postedAt: string;
    receiptNumber: string;
    total: string;
    remaining?: string;
    lines: {
      name: string;
      kind: "service" | "product";
      quantity: string;
      unit: string;
      net: string;
    }[];
  }>;
  visits: Page<{
    appointmentId: string;
    service: string;
    startsAt: string;
    staff: string;
    status: AppointmentStatus;
    source: BookingSource;
  }>;
};

const salonTime = new Intl.DateTimeFormat("en-LK", {
  timeZone: "Asia/Colombo",
  dateStyle: "medium",
  timeStyle: "short",
});
function pageNumber(value: unknown) {
  return typeof value === "string" && /^[1-9]\d{0,5}$/.test(value)
    ? Number(value)
    : 1;
}

export async function CustomerHistory({
  id,
  query,
  request,
}: {
  id: string;
  query: Record<string, string | string[] | undefined>;
  request: Parameters<typeof readCustomers>[1];
}) {
  const salesPage = pageNumber(query.salesPage);
  const visitsPage = pageNumber(query.visitsPage);
  const path = `${customersPath}/${id}`;
  const params = `salesPage=${salesPage}&visitsPage=${visitsPage}`;
  const result = await readCustomers<History>(
    `customers/${id}/history?${params}`,
    request,
  );
  if (result.status !== "ready")
    return (
      <div className="workspace-panel" id="history">
        <p role="alert">Customer history is temporarily unavailable.</p>
        <Link
          className="customer-link"
          href={`${path}?${params}#history`}
          prefetch={false}
        >
          Try again
        </Link>
      </div>
    );
  const { currency, totalSpent, saleCount, sales, visits } = result.data;
  const money = (value: string) => formatCatalogPrice(currency, value);
  function pagination(kind: "sales" | "visits") {
    const { page, hasNext } = kind === "sales" ? sales : visits;
    if (page === 1 && !hasNext) return null;
    const link = (n: number) =>
      `${path}?salesPage=${kind === "sales" ? n : salesPage}&visitsPage=${kind === "visits" ? n : visitsPage}#customer-${kind}`;
    return (
      <nav
        className="customer-pagination"
        aria-label={kind === "sales" ? "Purchase pages" : "Appointment pages"}
      >
        {page > 1 && (
          <Link className="customer-link" href={link(page - 1)}>
            ← Previous
          </Link>
        )}
        <span>Page {page}</span>
        {hasNext && (
          <Link className="customer-link" href={link(page + 1)}>
            Next →
          </Link>
        )}
      </nav>
    );
  }
  return (
    <section
      id="history"
      className="customer-history"
      aria-labelledby="history-heading"
    >
      <header className="workspace-panel history-summary">
        <div>
          <h2 id="history-heading">Customer history</h2>
          <p className="customer-muted">
            {saleCount} posted {saleCount === 1 ? "sale" : "sales"} · All dates
            in Sri Lanka time
          </p>
        </div>
        <div>
          <span className="customer-muted">
            Total spent after discounts and corrections
          </span>
          <strong>{money(totalSpent)}</strong>
        </div>
      </header>
      <div className="history-columns">
        <section
          className="workspace-panel"
          id="customer-sales"
          aria-labelledby="purchase-heading"
        >
          <h3 id="purchase-heading">Purchases</h3>
          {!sales.items.length && (
            <p className="customer-muted">
              {sales.page === 1
                ? "No posted sales yet."
                : "No purchases on this page."}
            </p>
          )}
          {sales.items.map((sale) => (
            <article key={sale.id}>
              <div className="history-row">
                <Link
                  className="customer-link"
                  href={`${checkoutPath}/${sale.id}`}
                >
                  Receipt {sale.receiptNumber}
                </Link>
                <strong>{money(sale.total)}</strong>
                {sale.remaining !== undefined && (
                  <span>After corrections {money(sale.remaining)}</span>
                )}
              </div>
              <time className="customer-muted" dateTime={sale.postedAt}>
                {salonTime.format(new Date(sale.postedAt))}
              </time>
              <ul>
                {sale.lines.map((line, i) => (
                  <li className="history-row" key={i}>
                    <span>
                      {line.name}{" "}
                      <small className="customer-muted">
                        {line.kind === "product"
                          ? `· ${line.quantity} ${line.unit}`
                          : `· Service × ${line.quantity}`}
                      </small>
                    </span>
                    <span>{money(line.net)}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
          {pagination("sales")}
        </section>
        <section
          className="workspace-panel"
          id="customer-visits"
          aria-labelledby="visits-heading"
        >
          <h3 id="visits-heading">Appointments</h3>
          {!visits.items.length && (
            <p className="customer-muted">
              {visits.page === 1
                ? "No appointments yet."
                : "No appointments on this page."}
            </p>
          )}
          {visits.items.map((v) => (
            <article key={v.appointmentId + v.startsAt}>
              <div className="history-row">
                <Link
                  className="customer-link"
                  href={`/workspace/appointments/${v.appointmentId}`}
                >
                  {v.service}
                </Link>
                <strong>{statusLabels[v.status]}</strong>
              </div>
              <time dateTime={v.startsAt}>
                {salonTime.format(new Date(v.startsAt))}
              </time>
              <p className="customer-muted">
                {v.staff} · {bookingSources[v.source]}
              </p>
            </article>
          ))}
          {pagination("visits")}
        </section>
      </div>
    </section>
  );
}
