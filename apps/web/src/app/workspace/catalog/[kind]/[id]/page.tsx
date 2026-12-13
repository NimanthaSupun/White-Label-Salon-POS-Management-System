import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { catalogAccess, readCatalog } from "@/features/catalog/catalog-access";
import { CategoryForm, ServiceForm } from "@/features/catalog/catalog-form";
import {
  catalogError,
  catalogIdPattern,
  catalogListPath,
  catalogPath,
  formatCatalogPrice,
  type CatalogService,
  type Category,
  type ServiceOptions,
} from "@/features/catalog/catalog";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Catalog entry | Salon POS" };
export const instant = false;

export default async function CatalogEntry({
  params,
  searchParams,
}: PageProps<"/workspace/catalog/[kind]/[id]">) {
  const [access, { kind, id }, query] = await Promise.all([
    catalogAccess(),
    params,
    searchParams,
  ]);
  if (
    (kind !== "categories" && kind !== "services") ||
    (id !== "new" && !catalogIdPattern.test(id))
  )
    notFound();
  const path = `${catalogPath}/${kind}/${id}` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  const isNew = id === "new";
  if (isNew && !access.canManage) redirect(`${catalogPath}?error=access`);

  const [result, options] = await Promise.all([
    isNew
      ? null
      : readCatalog<Category | (CatalogService & { currency: string })>(
          `catalog/${kind}/${id}`,
          access.request,
        ),
    kind === "services" && access.canManage
      ? readCatalog<ServiceOptions>("catalog/service-options", access.request)
      : null,
  ]);
  const entry = result?.status === "ready" ? result.data : undefined;
  const category = entry && !("priceMode" in entry) ? entry : undefined;
  const service = entry && "priceMode" in entry ? entry : undefined;
  const entryLabel = kind === "categories" ? "category" : "service";
  const title = entry?.name ?? (isNew ? `Add ${entryLabel}` : "Catalog entry");
  const error = catalogError(query.error);

  return (
    <WorkspaceShell section="catalog" {...access.session}>
      <Link
        href={catalogListPath(
          kind,
          entry && !entry.active ? "inactive" : "active",
        )}
        className="catalog-link catalog-back"
      >
        ← {kind === "categories" ? "Categories" : "Services"}
      </Link>
      <div className="workspace-heading catalog-heading">
        <h1>{title}</h1>
      </div>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {entry && (query.saved === "created" || query.saved === "updated") && (
        <p className="workspace-notice" role="status">
          {query.saved === "created"
            ? "Catalog entry added."
            : "Catalog entry saved."}
        </p>
      )}
      {result?.status === "missing" ? (
        <p className="workspace-panel" role="alert">
          Catalog entry not found.
        </p>
      ) : result?.status === "unavailable" ||
        (options && options.status !== "ready") ? (
        <div className="workspace-panel">
          <p role="alert">The catalog entry is temporarily unavailable.</p>
          <Link className="catalog-link" href={path}>
            Try again
          </Link>
        </div>
      ) : access.canManage ? (
        kind === "categories" ? (
          <CategoryForm key={category?.revision} category={category} />
        ) : options?.status === "ready" && options.data.categories.length ? (
          <ServiceForm
            key={service?.revision}
            service={service}
            options={options.data}
          />
        ) : (
          <div className="workspace-panel workspace-editor catalog-editor">
            <p>Add a category before creating a service.</p>
            <Link
              href={`${catalogPath}/categories/new`}
              className="workspace-primary"
            >
              Add category
            </Link>
          </div>
        )
      ) : (
        entry && (
          <dl className="workspace-panel catalog-editor catalog-fields catalog-details">
            <div>
              <dt>Status</dt>
              <dd>{entry.active ? "Active" : "Inactive"}</dd>
            </div>
            {category && (
              <div>
                <dt>Sort order</dt>
                <dd>{category.sortOrder}</dd>
              </div>
            )}
            {service && (
              <>
                <div>
                  <dt>Category</dt>
                  <dd>{service.categoryName}</dd>
                </div>
                <div>
                  <dt>Service code</dt>
                  <dd>{service.code}</dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>{service.durationMinutes} minutes</dd>
                </div>
                <div>
                  <dt>Pricing mode</dt>
                  <dd>
                    {service.priceMode === "FIXED" ? "Fixed" : "Variable"}
                  </dd>
                </div>
                <div>
                  <dt>Base price</dt>
                  <dd>
                    {formatCatalogPrice(service.currency, service.basePrice)}
                  </dd>
                </div>
              </>
            )}
          </dl>
        )
      )}
    </WorkspaceShell>
  );
}
