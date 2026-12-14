import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { catalogAccess, readCatalog } from "@/features/catalog/catalog-access";
import {
  catalogIdPattern,
  formatCatalogPrice,
} from "@/features/catalog/catalog";
import { ProductForm, RetailCategoryForm } from "@/features/retail/retail-form";
import {
  retailDraftCookie,
  retailEndpoints,
  retailError,
  retailListPath,
  retailPath,
  type ProductCategory,
  type ProductOptions,
  type RetailDraft,
  type RetailProduct,
} from "@/features/retail/retail";
import { readWorkspaceState } from "@/features/workspace/browser-state";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const metadata: Metadata = { title: "Retail catalog entry | Salon POS" };
export const instant = false;

type ProductDetail = RetailProduct & { currency: string };

function isProduct(
  entry: ProductCategory | ProductDetail,
): entry is ProductDetail {
  return "sku" in entry;
}

export default async function RetailEntry({
  params,
  searchParams,
}: PageProps<"/workspace/retail/[kind]/[id]">) {
  const [access, { kind, id }, query] = await Promise.all([
    catalogAccess(),
    params,
    searchParams,
  ]);
  if (
    (kind !== "products" && kind !== "categories") ||
    (id !== "new" && !catalogIdPattern.test(id))
  )
    notFound();
  const path = `${retailPath}/${kind}/${id}` as const;
  if (!access) return <WorkspaceUnavailable path={path} />;
  const isNew = id === "new";
  if (isNew && !access.canManage) redirect(`${retailPath}?error=access`);
  const error = retailError(query.error);

  const [result, options, stored] = await Promise.all([
    isNew
      ? null
      : readCatalog<ProductCategory | ProductDetail>(
          `${retailEndpoints[kind]}/${id}`,
          access.request,
        ),
    kind === "products" && access.canManage
      ? readCatalog<ProductOptions>("catalog/product-options", access.request)
      : null,
    error && access.canManage
      ? readWorkspaceState<RetailDraft>(
          retailDraftCookie,
          access.session.csrfToken,
        )
      : null,
  ]);
  if (result?.status === "missing") notFound();
  const entry = result?.status === "ready" ? result.data : undefined;
  const product = entry && isProduct(entry) ? entry : undefined;
  const category = entry && !isProduct(entry) ? entry : undefined;
  const draft = stored?.entry === path ? stored.values : undefined;
  const noun = kind === "products" ? "product" : "category";
  const title = entry?.name ?? (isNew ? `Add ${noun}` : "Retail catalog entry");

  return (
    <WorkspaceShell section="retail" {...access.session}>
      <Link
        href={retailListPath(
          kind,
          entry && !entry.active ? "inactive" : "active",
        )}
        className="catalog-link catalog-back"
      >
        ← {kind === "products" ? "Products" : "Categories"}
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
          {kind === "products" ? "Product" : "Category"}{" "}
          {query.saved === "created" ? "added." : "saved."}
        </p>
      )}
      {result?.status === "unavailable" ||
      (options && options.status !== "ready") ? (
        <div className="workspace-panel">
          <p role="alert">The retail entry is temporarily unavailable.</p>
          <Link className="catalog-link" href={path}>
            Try again
          </Link>
        </div>
      ) : access.canManage ? (
        kind === "categories" ? (
          <RetailCategoryForm
            key={category?.revision}
            category={category}
            draft={draft}
          />
        ) : (
          options?.status === "ready" && (
            <ProductForm
              key={product?.revision}
              product={product}
              options={options.data}
              draft={draft}
            />
          )
        )
      ) : (
        entry && (
          <dl className="workspace-panel catalog-editor catalog-fields catalog-details">
            <div>
              <dt>Status</dt>
              <dd>{entry.active ? "Active" : "Inactive"}</dd>
            </div>
            {product && (
              <>
                <div>
                  <dt>Category</dt>
                  <dd>{product.categoryName ?? "No category"}</dd>
                </div>
                <div>
                  <dt>SKU</dt>
                  <dd>{product.sku}</dd>
                </div>
                {product.barcode && (
                  <div>
                    <dt>Barcode</dt>
                    <dd>{product.barcode}</dd>
                  </div>
                )}
                <div>
                  <dt>Selling unit</dt>
                  <dd>{product.unit}</dd>
                </div>
                <div>
                  <dt>Selling price</dt>
                  <dd>
                    {formatCatalogPrice(product.currency, product.sellingPrice)}
                  </dd>
                </div>
                <div>
                  <dt>Reorder level</dt>
                  <dd>{product.reorderLevel}</dd>
                </div>
              </>
            )}
          </dl>
        )
      )}
    </WorkspaceShell>
  );
}
