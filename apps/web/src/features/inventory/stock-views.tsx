import Link from "next/link";
import { lowStockPath, stockPath } from "./inventory";

export function StockViews({
  current,
  owner,
}: {
  owner: boolean;
  current:
    "audit" | "valuation" | "movements" | "low-stock" | "batches" | "recipes";
}) {
  return (
    <nav className="catalog-tabs" aria-label="Stock views">
      <Link
        href={stockPath}
        aria-current={current === "movements" ? "page" : undefined}
      >
        Movement history
      </Link>
      <Link
        href={lowStockPath}
        aria-current={current === "low-stock" ? "page" : undefined}
      >
        Low stock
      </Link>
      <Link
        href="/workspace/stock/batches"
        aria-current={current === "batches" ? "page" : undefined}
      >
        Batches & expiry
      </Link>
      {owner && (
        <Link
          href="/workspace/stock/valuation"
          aria-current={current === "valuation" ? "page" : undefined}
        >
          Valuation & counts
        </Link>
      )}
      {owner && (
        <Link
          href="/workspace/stock/recipes"
          aria-current={current === "recipes" ? "page" : undefined}
        >
          Service recipes
        </Link>
      )}
      {owner && (
        <Link
          href="/workspace/stock/audit"
          aria-current={current === "audit" ? "page" : undefined}
        >
          Monthly stock audit
        </Link>
      )}
    </nav>
  );
}
