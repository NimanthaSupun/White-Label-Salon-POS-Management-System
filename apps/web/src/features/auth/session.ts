import "server-only";
import { cookies, headers } from "next/headers";
import { salonApiUrl } from "@/lib/salon-api";

const localCookie = "salon_session";
const secureCookie = "__Host-salon_session";
const opaqueValue = /^[A-Za-z0-9_-]{43}$/;

type SessionRequest = {
  origin: string | null;
  cookie: string;
};

type SessionResult =
  | { status: "anonymous" }
  | { status: "expired" }
  | { status: "unavailable" }
  | {
      status: "ready";
      email: string;
      role: string;
      capabilities: string[];
      csrfToken: string;
    };

export async function readSessionRequest(): Promise<SessionRequest> {
  const request = await headers();
  const rawOrigin = request.get("origin");
  const origin = rawOrigin && URL.parse(rawOrigin);
  const cookie = (request.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(
      (part) =>
        part.startsWith(`${secureCookie}=`) ||
        part.startsWith(`${localCookie}=`),
    )
    .join("; ");
  return {
    origin:
      origin &&
      origin.origin === rawOrigin &&
      (origin.protocol === "http:" || origin.protocol === "https:")
        ? rawOrigin
        : null,
    cookie,
  };
}

export async function sessionApiRequest(
  path:
    | "auth/login"
    | `documents/${"receipt" | "payslip"}/${"open" | "manage"}`
    | "auth/me"
    | "auth/logout"
    | "admin/settings"
    | "admin/messages"
    | `reports/profit?${string}`
    | `reports/profit/export?${string}`
    | `reports/sales?${string}`
    | `reports/sales/export?${string}`
    | `dashboard?${string}`
    | "me/dashboard"
    | "expense-categories"
    | `expense-categories/${string}`
    | "expense-entry"
    | `expense-entry/${string}`
    | "me/expenses"
    | `me/expenses?${string}`
    | "expenses"
    | `expenses?${string}`
    | `expenses/${string}`
    | `reconciliation/daily?${string}`
    | "cash-sessions"
    | `cash-sessions?${string}`
    | `cash-sessions/${string}`
    | "commissions/rules"
    | "commissions/grades"
    | `commissions/grades/${string}`
    | `commissions/report?${string}`
    | `commissions/report/export?${string}`
    | `me/commissions?${string}`
    | "admin/tax-policies"
    | "admin/business-hours"
    | "appointments/availability/options"
    | `appointments/availability?${string}`
    | "appointments"
    | `appointments?${string}`
    | `appointments/${string}`
    | `me/appointments?${string}`
    | "staff"
    | `staff?${string}`
    | `staff/${string}`
    | "customers"
    | `customers?${string}`
    | `customers/${string}`
    | "suppliers"
    | `suppliers?${string}`
    | `suppliers/${string}`
    | "stock/transfers"
    | "stock/waste"
    | "stock/internal-adjustments"
    | `stock/audit?${string}`
    | "stock/internal-counts"
    | "stock/counts"
    | "stock/adjustments"
    | "stock/opening-valuations"
    | "goods-receipts"
    | `goods-receipts?${string}`
    | `goods-receipts/${string}`
    | "stock/recipes"
    | `stock/recipes?saleId=${string}`
    | `stock/valuation?${string}`
    | `stock/products/${string}/count`
    | `stock/movements?${string}`
    | `stock/batches?${string}`
    | `stock/low-stock?${string}`
    | "sales"
    | `sales?${string}`
    | `sales/${string}`
    | `catalog/${string}`,
  session: SessionRequest,
  {
    method = "GET",
    body,
    csrfToken,
  }: {
    method?: "GET" | "POST" | "PATCH";
    body?: string | FormData;
    csrfToken?: string;
  } = {},
) {
  const url = salonApiUrl(path);
  if (!url || (method !== "GET" && !session.origin)) return null;

  const requestHeaders = new Headers();
  if (session.cookie) requestHeaders.set("cookie", session.cookie);
  if (session.origin) requestHeaders.set("origin", session.origin);
  if (typeof body === "string")
    requestHeaders.set("content-type", "application/json");
  if (csrfToken) requestHeaders.set("x-csrf-token", csrfToken);

  try {
    return await fetch(url, {
      method,
      headers: requestHeaders,
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(
        path.startsWith("reports/") ||
          path.startsWith("commissions/report/export?")
          ? 30000
          : 5000,
      ),
    });
  } catch {
    return null;
  }
}

export async function getStaffSession(
  request?: SessionRequest,
): Promise<SessionResult> {
  const session = request ?? (await readSessionRequest());
  if (!session.cookie) return { status: "anonymous" };

  const response = await sessionApiRequest("auth/me", session);
  if (response?.status === 401 || response?.status === 403)
    return { status: "expired" };
  if (!response?.ok) return { status: "unavailable" };

  try {
    const data = await response.json();
    if (
      typeof data?.user?.email === "string" &&
      typeof data.user.role === "string" &&
      typeof data?.csrfToken === "string" &&
      opaqueValue.test(data.csrfToken)
    ) {
      return {
        status: "ready",
        email: data.user.email,
        role: data.user.role,
        capabilities: Array.isArray(data.capabilities)
          ? data.capabilities.filter(
              (value: unknown): value is string => typeof value === "string",
            )
          : [],
        csrfToken: data.csrfToken,
      };
    }
  } catch {
    return { status: "unavailable" };
  }
  return { status: "unavailable" };
}

function cookieOptions(origin: string) {
  const secure = new URL(origin).protocol === "https:";
  return {
    name: secure ? secureCookie : localCookie,
    secure,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
  };
}

export async function saveSessionCookie(response: Response, origin: string) {
  const options = cookieOptions(origin);
  const issued = response.headers
    .getSetCookie()
    .filter((cookie) => cookie.startsWith(`${options.name}=`));
  if (issued.length !== 1) return false;

  const [pair, ...attributes] = issued[0].split(";");
  const token = pair.slice(options.name.length + 1);
  const rawExpiry = attributes
    .map((value) => value.trim())
    .find((value) => value.toLowerCase().startsWith("expires="));
  const expires = new Date(rawExpiry?.slice("expires=".length) ?? "");
  if (!opaqueValue.test(token) || !(expires.getTime() > Date.now()))
    return false;

  (await cookies()).set({ ...options, value: token, expires });
  return true;
}

export async function clearSessionCookie(origin: string) {
  (await cookies()).set({ ...cookieOptions(origin), value: "", maxAge: 0 });
}
