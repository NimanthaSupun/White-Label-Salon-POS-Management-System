import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatCatalogPrice } from "@/features/catalog/catalog";
import {
  checkoutAccess,
  readCheckout,
} from "@/features/checkout/checkout-access";
import { checkoutIdPattern, checkoutPath } from "@/features/checkout/checkout";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const instant = false;
export const metadata = { title: "Variable price history | Salon POS" };
const labels = {
  set: "Price set",
  changed: "Price changed",
  cleared: "Price cleared",
  removed: "Line removed",
};
type History = {
  receiptNumber: string | null;
  currency: string;
  hasNext: boolean;
  items: Array<{
    id: string;
    occurredAt: string;
    actorEmail: string;
    kind: keyof typeof labels;
    serviceName: string;
    appointmentServiceId: string | null;
    previousPrice: string | null;
    newPrice: string | null;
  }>;
};
const timestamp = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Colombo",
});

export default async function PriceHistory({
  params,
  searchParams,
}: PageProps<"/workspace/checkout/[id]/price-history">) {
  const [access, { id }, query] = await Promise.all([
    checkoutAccess(),
    params,
    searchParams,
  ]);
  if (!checkoutIdPattern.test(id)) notFound();
  const sale = `${checkoutPath}/${id}` as const;
  const path = `${sale}/price-history` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.session.capabilities.includes("checkout:price-history"))
    redirect(sale);
  const page =
    typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page)
      ? Number(query.page)
      : 1;
  const result = await readCheckout<History>(
    `sales/${id}/price-history?page=${page}`,
    access.request,
  );
  if (result.status === "missing") notFound();
  if (result.status !== "ready") return <WorkspaceUnavailable path={path} />;
  const history = result.data;
  const price = (value: string | null) =>
    value === null ? "Unset" : formatCatalogPrice(history.currency, value);
  return (
    <WorkspaceShell section="checkout" {...access.session}>
      <Link className="catalog-link catalog-back" href={sale}>
        ←{" "}
        {history.receiptNumber
          ? `Receipt ${history.receiptNumber}`
          : "Checkout draft"}
      </Link>
      <div className="workspace-heading">
        <h1>Variable price history</h1>
      </div>
      <p>Unit prices before discounts · Newest first · Sri Lanka time</p>
      {!history.items.length && (
        <p className="workspace-notice">
          {page === 1
            ? "No variable price changes recorded for this sale."
            : "No more changes on this page."}
        </p>
      )}
      {history.items.map((item) => (
        <article key={item.id} className="checkout-line">
          <div className="checkout-line-heading">
            <strong>
              {item.serviceName}
              {item.appointmentServiceId ? " · Appointment" : ""}
            </strong>
            <time dateTime={item.occurredAt}>
              {timestamp.format(new Date(item.occurredAt))}
            </time>
          </div>
          <p>
            {labels[item.kind]} · {price(item.previousPrice)} →{" "}
            {item.kind === "removed" ? "Removed" : price(item.newPrice)}
          </p>
          <p>By {item.actorEmail}</p>
        </article>
      ))}
      <nav aria-label="Price history pages" className="checkout-summary">
        {page > 1 && (
          <Link className="catalog-link" href={`${path}?page=${page - 1}`}>
            Newer changes
          </Link>
        )}
        {history.hasNext && (
          <Link className="catalog-link" href={`${path}?page=${page + 1}`}>
            Older changes
          </Link>
        )}
      </nav>
    </WorkspaceShell>
  );
}
