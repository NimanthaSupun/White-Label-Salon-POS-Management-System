import { MessageConsent } from "@/features/customers/message-consent";
import { Rewards } from "@/features/customers/rewards";
import { Packages } from "@/features/customers/packages";
import { Advances } from "@/features/customers/advances";
import { CustomerCare } from "@/features/customers/customer-care";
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
  if (profile && !profile.archivedAt && query.messages === "1")
    return (
      <WorkspaceShell section="customers" {...access.session}>
        <div className="workspace-heading">
          <h1>{profile.displayName} · Appointment messages</h1>
        </div>
        <MessageConsent id={id} access={access} saved={query.result} />
      </WorkspaceShell>
    );
  const canAdvance = access.session.capabilities.includes("finance:manage");
  if (profile && canAdvance && query.rewards === "1")
    return (
      <WorkspaceShell section="customers" {...access.session}>
        <div className="workspace-heading customer-heading">
          <h1>{profile.displayName} · Rewards</h1>
        </div>
        <Rewards
          id={id}
          access={access}
          archived={!!profile.archivedAt}
          result={typeof query.result === "string" ? query.result : undefined}
        />
      </WorkspaceShell>
    );
  if (profile && canAdvance && query.packages === "1")
    return (
      <WorkspaceShell section="customers" {...access.session}>
        <div className="workspace-heading customer-heading">
          <h1>{profile.displayName} · Packages and memberships</h1>
        </div>
        <Packages
          id={id}
          access={access}
          archived={!!profile.archivedAt}
          result={typeof query.result === "string" ? query.result : undefined}
        />
      </WorkspaceShell>
    );
  if (profile && canAdvance && typeof query.advances === "string")
    return (
      <WorkspaceShell section="customers" {...access.session}>
        <div className="workspace-heading">
          <h1>{profile.displayName} · Advances</h1>
        </div>
        <Advances
          id={id}
          access={access}
          page={query.advances}
          archived={!!profile.archivedAt}
          result={typeof query.result === "string" ? query.result : undefined}
        />
      </WorkspaceShell>
    );
  const canCare = access.session.capabilities.includes("customers:care");
  if (profile && canCare && typeof query.care === "string")
    return (
      <WorkspaceShell section="customers" {...access.session}>
        <div className="workspace-heading customer-heading">
          <h1>{profile.displayName}</h1>
          {profile.archivedAt && <p>Archived · Read only</p>}
        </div>
        <CustomerCare
          key={profile.revision}
          id={id}
          page={query.care}
          result={typeof query.result === "string" ? query.result : undefined}
          access={access}
        />
      </WorkspaceShell>
    );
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
        {profile && !profile.archivedAt && (
          <Link
            className="customer-link"
            href={path + "?messages=1"}
            prefetch={false}
          >
            Appointment messages
          </Link>
        )}
        {canAdvance && profile && (
          <Link
            href={path + "?rewards=1"}
            className="customer-link"
            prefetch={false}
          >
            Vouchers and loyalty
          </Link>
        )}
        {canAdvance && profile && (
          <Link
            href={path + "?packages=1"}
            className="customer-link"
            prefetch={false}
          >
            Packages and memberships
          </Link>
        )}
        {canAdvance && profile && (
          <Link
            className="customer-link"
            href={path + "?advances=1"}
            prefetch={false}
          >
            Customer advances
          </Link>
        )}
        {canCare && profile && (
          <Link
            href={path + "?care=1"}
            prefetch={false}
            className="customer-link"
          >
            Private care record
          </Link>
        )}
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
