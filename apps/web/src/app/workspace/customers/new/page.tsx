import type { Metadata } from "next";
import Link from "next/link";
import { customerAccess } from "@/features/customers/customer-access";
import { readCustomerState } from "@/features/customers/customer-browser-state";
import { customerError } from "@/features/customers/customer-errors";
import { CustomerForm } from "@/features/customers/customer-form";
import {
  customersPath,
  type CustomerDraft,
} from "@/features/customers/customers";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Add customer | Salon POS" };
export const instant = false;

export default async function NewCustomer({
  searchParams,
}: PageProps<"/workspace/customers/new">) {
  const [access, query] = await Promise.all([customerAccess(), searchParams]);
  const path = `${customersPath}/new` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  const error = customerError(query.error);
  const draft =
    query.error === "fields"
      ? await readCustomerState<{ path: string; fields: CustomerDraft }>(
          "customer_draft",
          access.session.csrfToken,
        )
      : null;
  return (
    <WorkspaceShell section="customers" {...access.session}>
      <Link href={customersPath} className="customer-link customer-back">
        ← Customer directory
      </Link>
      <div className="workspace-heading">
        <h1>Add customer</h1>
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      <CustomerForm draft={draft?.path === path ? draft.fields : undefined} />
    </WorkspaceShell>
  );
}
