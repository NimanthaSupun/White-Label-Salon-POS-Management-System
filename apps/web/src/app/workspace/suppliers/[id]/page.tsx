import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  readSuppliers,
  supplierAccess,
} from "@/features/suppliers/supplier-access";
import { changeSupplierStatus } from "@/features/suppliers/supplier-actions";
import { readSupplierDraft } from "@/features/suppliers/supplier-draft";
import { SupplierForm } from "@/features/suppliers/supplier-form";
import {
  supplierDirectoryPath,
  supplierError,
  supplierIdPattern,
  suppliersPath,
  type SupplierProfile,
} from "@/features/suppliers/suppliers";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Supplier profile | Salon POS" };
export const instant = false;

const notices: Readonly<Record<string, string>> = {
  created: "Supplier added.",
  updated: "Supplier saved.",
  archived: "Supplier archived.",
  restored: "Supplier restored.",
};

export default async function SupplierDetails({
  params,
  searchParams,
}: PageProps<"/workspace/suppliers/[id]">) {
  const [access, { id }, query] = await Promise.all([
    supplierAccess(),
    params,
    searchParams,
  ]);
  const isNew = id === "new";
  if (!isNew && !supplierIdPattern.test(id)) notFound();
  const path = `${suppliersPath}/${id}` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (isNew && !access.canManage) redirect(`${suppliersPath}?error=manage`);

  const result = isNew
    ? null
    : await readSuppliers<SupplierProfile>(`suppliers/${id}`, access.request);
  if (result?.status === "missing") notFound();
  const supplier = result?.status === "ready" ? result.data : undefined;
  const stored =
    access.canManage && (query.error === "fields" || query.error === "save")
      ? await readSupplierDraft(access.session.csrfToken, path)
      : null;
  const staleDraft =
    stored && supplier && stored.revision !== supplier.revision;
  const draft = staleDraft ? null : stored;
  const error = supplierError(staleDraft ? "stale" : query.error);
  const notice =
    supplier &&
    typeof query.saved === "string" &&
    Object.hasOwn(notices, query.saved)
      ? notices[query.saved]
      : undefined;

  return (
    <WorkspaceShell section="suppliers" {...access.session}>
      <Link
        href={supplierDirectoryPath(
          supplier?.archivedAt ? "archived" : "active",
        )}
        className="catalog-link catalog-back"
      >
        ← Supplier directory
      </Link>
      <div className="workspace-heading catalog-heading">
        <div>
          <h1>
            {supplier?.name ?? (isNew ? "Add supplier" : "Supplier profile")}
          </h1>
          {supplier?.archivedAt && <p>Archived supplier</p>}
          {supplier &&
            access.session.capabilities.includes("finance:manage") && (
              <Link className="catalog-link" href={path + "/payables"}>
                Supplier balance and invoices
              </Link>
            )}
        </div>
      </div>
      {notice && (
        <p className="workspace-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {result?.status === "unavailable" ? (
        <div className="workspace-panel">
          <p role="alert">The supplier profile is temporarily unavailable.</p>
          <Link className="catalog-link" href={path}>
            Try again
          </Link>
        </div>
      ) : (
        <div className="supplier-profile">
          {access.canManage && !supplier?.archivedAt ? (
            <SupplierForm
              key={draft?.stamp ?? supplier?.revision}
              profile={supplier}
              requestId={isNew ? (draft?.requestId ?? randomUUID()) : undefined}
              draft={draft?.fields}
            />
          ) : (
            supplier && (
              <dl className="workspace-panel catalog-editor catalog-fields catalog-details">
                <div>
                  <dt>Phone</dt>
                  <dd>{supplier.phone ?? "—"}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{supplier.email ?? "—"}</dd>
                </div>
                <div className="supplier-wide-field supplier-address">
                  <dt>Address</dt>
                  <dd>{supplier.address ?? "—"}</dd>
                </div>
              </dl>
            )
          )}
          {supplier && access.canManage && (
            <details
              className="workspace-panel catalog-editor supplier-status"
              open={query.error === "status" || undefined}
            >
              <summary>
                {supplier.archivedAt ? "Restore supplier" : "Archive supplier"}
              </summary>
              <form
                action={changeSupplierStatus.bind(
                  null,
                  supplier.id,
                  supplier.revision,
                  supplier.archivedAt ? "restore" : "archive",
                )}
              >
                <p>
                  {supplier.archivedAt
                    ? "Restoring returns this record to the active directory."
                    : "Archiving removes this record from the active directory and keeps its history."}
                </p>
                <button type="submit" className="workspace-sign-out">
                  {supplier.archivedAt ? "Confirm restore" : "Confirm archive"}
                </button>
              </form>
            </details>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}
