import { CustomerHistory } from "@/features/customers/customer-history";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  customerAccess,
  readCustomers,
} from "@/features/customers/customer-access";
import { readCustomerState } from "@/features/customers/customer-browser-state";
import { customerError } from "@/features/customers/customer-errors";
import {
  ArchiveCustomerForm,
  CustomerForm,
} from "@/features/customers/customer-form";
import {
  customerIdPattern,
  customersPath,
  type CustomerDraft,
  type CustomerProfile,
} from "@/features/customers/customers";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Customer profile | Salon POS" };
export const instant = false;

export default async function CustomerDetails({
  params,
  searchParams,
}: PageProps<"/workspace/customers/[id]">) {
  const [access, { id }, query] = await Promise.all([
    customerAccess(),
    params,
    searchParams,
  ]);
  if (!customerIdPattern.test(id)) notFound();
  const path = `${customersPath}/${id}` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  const result = await readCustomers<CustomerProfile>(
    `customers/${id}`,
    access.request,
  );
  const profile = result.status === "ready" ? result.data : null;
  const error = customerError(query.error);
  const draft =
    profile && !profile.archivedAt && query.error === "fields"
      ? await readCustomerState<{ path: string; fields: CustomerDraft }>(
          "customer_draft",
          access.session.csrfToken,
        )
      : null;

  return (
    <WorkspaceShell section="customers" {...access.session}>
      <Link
        href={
          profile?.archivedAt
            ? `${customersPath}?status=archived`
            : customersPath
        }
        className="customer-link customer-back"
      >
        ← Customer directory
      </Link>
      <div className="workspace-heading customer-heading">
        <div>
          <h1>{profile?.displayName ?? "Customer profile"}</h1>
          {profile?.archivedAt && <p>Archived customer profile</p>}
        </div>
      </div>
      {error && profile && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {profile && (query.saved === "created" || query.saved === "updated") && (
        <p className="workspace-notice" role="status">
          {query.saved === "created"
            ? "Customer profile added."
            : "Customer profile saved."}
        </p>
      )}
      {profile ? (
        profile.archivedAt ? (
          <dl className="workspace-panel customer-editor customer-fields customer-details">
            <div>
              <dt>Phone</dt>
              <dd>{profile.phone ?? "—"}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{profile.email ?? "—"}</dd>
            </div>
          </dl>
        ) : (
          <div className="customer-profile">
            <CustomerForm
              key={profile.revision}
              profile={profile}
              draft={draft?.path === path ? draft.fields : undefined}
            />
            {access.session.capabilities.includes("customers:archive") && (
              <ArchiveCustomerForm
                profile={profile}
                initiallyOpen={query.error === "archive"}
              />
            )}
          </div>
        )
      ) : (
        <div className="workspace-panel">
          <p role="alert">
            {result.status === "missing"
              ? "Customer profile not found."
              : "The customer profile is temporarily unavailable."}
          </p>
          {result.status === "unavailable" && (
            <Link className="customer-link" href={path}>
              Try again
            </Link>
          )}
        </div>
      )}
      {profile && (
        <CustomerHistory id={id} query={query} request={access.request} />
      )}
    </WorkspaceShell>
  );
}
