import "server-only";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import { readCatalog } from "@/features/catalog/catalog-access";
import type { CatalogPage, CatalogService } from "@/features/catalog/catalog";
import type { RetailProduct } from "@/features/retail/retail";
import type { CartItem, ItemKind } from "./checkout";

type Request = Awaited<ReturnType<typeof readSessionRequest>>;
type Endpoint = "sales" | `sales?${string}` | `sales/${string}`;

export async function checkoutAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  if (!session.capabilities.includes("checkout:draft"))
    redirect("/workspace?notice=checkout-access");
  return { request, session };
}

export async function readCheckout<T>(endpoint: Endpoint, request: Request) {
  const response = await sessionApiRequest(endpoint, request);
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=checkout-access");
  if (response?.status === 404) return { status: "missing" } as const;
  const data = response?.ok
    ? ((await response.json().catch(() => null)) as T | null)
    : null;
  return data
    ? ({ status: "ready", data } as const)
    : ({ status: "unavailable" } as const);
}

export async function checkoutItems(
  request: Request,
  kind: ItemKind,
  q: string,
) {
  const result = await readCatalog<CatalogPage<CatalogService | RetailProduct>>(
    `catalog/${kind === "product" ? "products" : "services"}?${new URLSearchParams({ q })}`,
    request,
  );
  if (result.status !== "ready") return null;
  const items: CartItem[] = result.data.items.map((row) =>
    "sku" in row
      ? {
          id: row.id,
          name: row.name,
          code: row.sku,
          price: row.sellingPrice,
          variable: false,
        }
      : {
          id: row.id,
          name: row.name,
          code: row.code,
          price: row.basePrice,
          variable: row.priceMode === "VARIABLE",
        },
  );
  return { items, hasNext: result.data.hasNext };
}
