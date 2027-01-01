import "server-only";

import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import { readCatalog } from "@/features/catalog/catalog-access";
import type { CatalogPage } from "@/features/catalog/catalog";
import type { RetailProduct } from "@/features/retail/retail";

type Request = Awaited<ReturnType<typeof readSessionRequest>>;
type InventoryApiPath =
  | "goods-receipts"
  | `goods-receipts?${string}`
  | `goods-receipts/${string}`
  | `stock/audit?${string}`
  | "stock/recipes"
  | `stock/recipes?saleId=${string}`
  | `stock/valuation?${string}`
  | `stock/products/${string}/count`
  | `stock/movements?${string}`
  | `stock/batches?${string}`
  | `stock/low-stock?${string}`;

export async function inventoryAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  if (!session.capabilities.includes("inventory:read"))
    redirect("/workspace?notice=inventory-access");
  return {
    request,
    session,
    canReceive: session.capabilities.includes("inventory:receive"),
  };
}

export async function readInventory<T>(
  path: InventoryApiPath,
  request: Request,
) {
  const response = await sessionApiRequest(path, request);
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=inventory-access");
  if (response?.status === 404) return { status: "missing" } as const;
  const data = response?.ok
    ? ((await response.json().catch(() => null)) as T | null)
    : null;
  return data
    ? ({ status: "ready", data } as const)
    : ({ status: "unavailable" } as const);
}

export function activeProducts(request: Request, q: string) {
  return readCatalog<CatalogPage<RetailProduct>>(
    `catalog/products?${new URLSearchParams({ q })}`,
    request,
  );
}
