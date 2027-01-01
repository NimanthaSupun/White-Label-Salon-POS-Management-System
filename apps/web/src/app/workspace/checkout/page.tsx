import { EmptyState } from "@/features/workspace/empty-state";
import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import {
  formatCatalogPrice,
  type CatalogPage,
} from "@/features/catalog/catalog";
import {
  checkoutAccess,
  readCheckout,
} from "@/features/checkout/checkout-access";
import { startCheckout } from "@/features/checkout/checkout-actions";
import {
  checkoutError,
  checkoutIdPattern,
  checkoutPath,
  type CheckoutSummary,
} from "@/features/checkout/checkout";
import { inventoryPage } from "@/features/inventory/inventory";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Checkout | Salon POS" };
export const instant = false;

const salonTime = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

export default async function CheckoutList({
  searchParams,
}: PageProps<"/workspace/checkout">) {
  const [access, query] = await Promise.all([checkoutAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={checkoutPath} />;
  const page = inventoryPage(query.page);
  const posted = query.status === "posted";
  const pageHref = (nextPage: number) =>
    `${checkoutPath}?${new URLSearchParams({
      page: String(nextPage),
      ...(posted ? { status: "posted" } : {}),
    })}`;
  const result = await readCheckout<CatalogPage<CheckoutSummary>>(
    `sales?page=${page}&status=${posted ? "POSTED" : "DRAFT"}`,
    access.request,
  );
  const error = checkoutError(query.error);
  const requestId =
    typeof query.retry === "string" && checkoutIdPattern.test(query.retry)
      ? query.retry
      : randomUUID();
  return (
    <WorkspaceShell section="checkout" {...access.session}>
      <div className="workspace-heading catalog-heading">
        <h1>Checkout</h1>
        <form action={startCheckout.bind(null, requestId, false)}>
          <button type="submit" className="workspace-primary">
            New checkout
          </button>
        </form>
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      <section
        className="workspace-panel catalog-directory"
        aria-label={posted ? "Posted sales" : "Saved checkout drafts"}
      >
        <nav className="catalog-tabs" aria-label="Checkout status">
          <Link href={checkoutPath} aria-current={!posted ? "page" : undefined}>
            Drafts
          </Link>
          <Link
            href={`${checkoutPath}?status=posted`}
            aria-current={posted ? "page" : undefined}
          >
            Posted sales
          </Link>
        </nav>
        {result.status === "ready" ? (
          <>
            {result.data.items.length ? (
              <ul className="catalog-list">
                {result.data.items.map((draft) => (
                  <li key={draft.id}>
                    <Link href={`${checkoutPath}/${draft.id}`}>
                      <span className="catalog-list-name">
                        <strong>
                          {draft.receiptNumber ??
                            draft.customerName ??
                            "Walk-in"}
                        </strong>
                        <span className="catalog-muted">
                          {posted && `${draft.customerName ?? "Walk-in"} · `}
                          {draft.appointmentId ? "Appointment · " : ""}
                          {salonTime.format(
                            new Date(draft.postedAt ?? draft.revision),
                          )}
                        </span>
                      </span>
                      {draft.total !== null && (
                        <strong>
                          {formatCatalogPrice(draft.currency, draft.total)}
                        </strong>
                      )}
                      <span className="catalog-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState kind="checkout">
                {posted
                  ? "No posted sales on this page."
                  : "No checkout drafts on this page."}
              </EmptyState>
            )}
            {(page > 1 || result.data.hasNext) && (
              <nav className="catalog-pagination" aria-label="Checkout pages">
                {page > 1 && (
                  <Link href={pageHref(page - 1)} className="catalog-link">
                    Previous
                  </Link>
                )}
                <span>Page {page}</span>
                {result.data.hasNext && (
                  <Link href={pageHref(page + 1)} className="catalog-link">
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <p role="alert">Checkout is temporarily unavailable.</p>
        )}
      </section>
    </WorkspaceShell>
  );
}
