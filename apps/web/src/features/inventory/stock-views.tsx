import Link from "next/link";
import { lowStockPath, stockPath } from "./inventory";

export function StockViews({
  current,
  owner,
}: {
  owner: boolean;
  current: "valuation" | "movements" | "low-stock";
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
      {owner && (
        <Link
          href="/workspace/stock/valuation"
          aria-current={current === "valuation" ? "page" : undefined}
        >
          Valuation & counts
        </Link>
      )}
    </nav>
  );
}
