import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import type { CatalogPage } from "@/features/catalog/catalog";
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

export const metadata: Metadata = { title: "Checkout drafts | Salon POS" };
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
  const result = await readCheckout<CatalogPage<CheckoutSummary>>(
    `sales?page=${page}`,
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
        <h1>Checkout drafts</h1>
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
        aria-label="Saved checkout drafts"
      >
        {result.status === "ready" ? (
          <>
            {result.data.items.length ? (
              <ul className="catalog-list">
                {result.data.items.map((draft) => (
                  <li key={draft.id}>
                    <Link href={`${checkoutPath}/${draft.id}`}>
                      <span className="catalog-list-name">
                        <strong>{draft.customerName ?? "Walk-in"}</strong>
                        <span className="catalog-muted">
                          {draft.appointmentId ? "Appointment · " : ""}
                          {salonTime.format(new Date(draft.revision))}
                        </span>
                      </span>
                      <span className="catalog-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {page > 1
                  ? "No drafts on this page."
                  : "No checkout drafts yet."}
              </p>
            )}
            {(page > 1 || result.data.hasNext) && (
              <nav
                className="catalog-pagination"
                aria-label="Checkout draft pages"
              >
                {page > 1 && (
                  <Link
                    href={`${checkoutPath}?page=${page - 1}`}
                    className="catalog-link"
                  >
                    Previous
                  </Link>
                )}
                <span>Page {page}</span>
                {result.data.hasNext && (
                  <Link
                    href={`${checkoutPath}?page=${page + 1}`}
                    className="catalog-link"
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <p role="alert">Checkout drafts are temporarily unavailable.</p>
        )}
      </section>
    </WorkspaceShell>
  );
}
