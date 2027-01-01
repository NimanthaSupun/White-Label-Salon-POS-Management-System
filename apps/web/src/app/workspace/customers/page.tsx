import { EmptyState } from "@/features/workspace/empty-state";
import type { Metadata } from "next";
import Link from "next/link";
import {
  customerAccess,
  readCustomers,
} from "@/features/customers/customer-access";
import { searchCustomers } from "@/features/customers/customer-actions";
import { readCustomerState } from "@/features/customers/customer-browser-state";
import {
  customersPath,
  type CustomerPage,
  type CustomerStatus,
} from "@/features/customers/customers";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Customer directory | Salon POS" };
export const instant = false;

function directoryUrl(status: CustomerStatus, page = 1) {
  const query = new URLSearchParams();
  if (status === "archived") query.set("status", status);
  if (page > 1) query.set("page", String(page));
  return query.size ? `${customersPath}?${query}` : customersPath;
}

export default async function CustomersDirectory({
  searchParams,
}: PageProps<"/workspace/customers">) {
  const [access, params] = await Promise.all([customerAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={customersPath} />;
  const status = params.status === "archived" ? "archived" : "active";
  const page =
    typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page)
      ? Number(params.page)
      : 1;
  const search =
    (await readCustomerState<string>(
      "customer_search",
      access.session.csrfToken,
    )) ?? "";
  const filters = new URLSearchParams({
    status,
    page: String(page),
    q: search,
  });
  const result = await readCustomers<CustomerPage>(
    `customers?${filters}`,
    access.request,
  );

  return (
    <WorkspaceShell section="customers" {...access.session}>
      <div className="workspace-heading customer-heading">
        <div>
          <h1>Customer directory</h1>
          <p>Find customers and manage their contact details.</p>
        </div>
        <Link href={`${customersPath}/new`} className="workspace-primary">
          Add customer
        </Link>
      </div>
      {params.archived === "1" && (
        <p className="workspace-notice" role="status">
          Customer profile archived.
        </p>
      )}
      {params.searchError === "1" && (
        <p className="workspace-notice workspace-error" role="alert">
          Couldn’t apply the search. Please try again.
        </p>
      )}
      <section
        className="workspace-panel customer-directory"
        aria-label="Customer profiles"
      >
        <nav className="customer-filters" aria-label="Customer status">
          <Link
            href={directoryUrl("active")}
            aria-current={status === "active" ? "page" : undefined}
          >
            Active
          </Link>
          <Link
            href={directoryUrl("archived")}
            aria-current={status === "archived" ? "page" : undefined}
          >
            Archived
          </Link>
        </nav>
        <form
          action={searchCustomers.bind(null, status)}
          className="customer-search"
        >
          <div className="workspace-field">
            <label htmlFor="customer-search">Search by name or phone</label>
            <input
              id="customer-search"
              name="q"
              type="search"
              maxLength={80}
              defaultValue={search}
              autoComplete="off"
              key={search}
            />
          </div>
          <button type="submit" className="workspace-sign-out">
            Search
          </button>
          {search && (
            <button
              type="submit"
              className="customer-link"
              name="clear"
              value="1"
            >
              Clear search
            </button>
          )}
        </form>
        {result.status === "ready" ? (
          <>
            {result.data.items.length ? (
              <ul className="customer-list">
                {result.data.items.map((customer) => (
                  <li key={customer.id}>
                    <Link href={`${customersPath}/${customer.id}`}>
                      <span className="customer-list-name">
                        <strong>{customer.displayName}</strong>
                        {customer.phone && (
                          <span className="customer-muted">
                            {customer.phone}
                          </span>
                        )}
                      </span>
                      <span className="customer-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState kind="customers">
                {search
                  ? "No customers match your search."
                  : page > 1
                    ? "No customers on this page."
                    : `No ${status} customer profiles yet.`}
              </EmptyState>
            )}
            {(page > 1 || result.data.hasNext) && (
              <nav
                className="customer-pagination"
                aria-label="Customer directory pages"
              >
                {page > 1 && (
                  <Link
                    className="customer-link"
                    href={directoryUrl(status, page - 1)}
                  >
                    Previous
                  </Link>
                )}
                <span className="customer-muted">Page {result.data.page}</span>
                {result.data.hasNext && (
                  <Link
                    className="customer-link"
                    href={directoryUrl(status, page + 1)}
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </>
        ) : (
          <div>
            <p role="alert">
              The customer directory is temporarily unavailable.
            </p>
            <Link className="customer-link" href={directoryUrl(status, page)}>
              Try again
            </Link>
          </div>
        )}
      </section>
    </WorkspaceShell>
  );
}
