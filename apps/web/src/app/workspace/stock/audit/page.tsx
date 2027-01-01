import Link from "next/link";
import { redirect } from "next/navigation";
import {
  inventoryAccess,
  readInventory,
} from "@/features/inventory/inventory-access";
import { StockViews } from "@/features/inventory/stock-views";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const instant = false;
const path = "/workspace/stock/audit";
type Item = { productId: string; sku: string; name: string; location: string };
type Audit = {
  current: string;
  month: string;
  checked: number;
  total: number;
  hasNext: boolean;
  missing: Item[];
  totals: { kind: string; known: string; unknown: number; records: number }[];
  entries: (Item & {
    id: string;
    kind: string;
    unit: string;
    expected: string | null;
    counted: string | null;
    variance: string;
    cost: string | null;
    reason: string;
    at: string;
    actor: string;
  })[];
};
function title(item: Item) {
  return (
    item.name +
    " · " +
    item.sku +
    " · " +
    (item.location === "BACK_BAR" ? "Back bar" : "Retail")
  );
}
const stamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Colombo",
  dateStyle: "medium",
  timeStyle: "short",
});
export default async function MonthlyAudit({
  searchParams,
}: PageProps<"/workspace/stock/audit">) {
  const [access, q] = await Promise.all([inventoryAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path="/workspace/stock" />;
  if (!access.session.capabilities.includes("inventory:valuation"))
    redirect("/workspace/stock");
  const page =
    typeof q.page === "string" && /^[1-9]\d{0,5}$/.test(q.page)
      ? Number(q.page)
      : 1;
  const query = new URLSearchParams({ page: String(page) });
  if (typeof q.month === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(q.month))
    query.set("month", q.month);
  const result = await readInventory<Audit>(
    `stock/audit?${query}`,
    access.request,
  );
  if (result.status !== "ready")
    return <WorkspaceUnavailable path="/workspace/stock" />;
  const a = result.data;
  const jump = (n: number) => path + "?month=" + a.month + "&page=" + n;
  return (
    <WorkspaceShell section="stock" {...access.session}>
      <div className="workspace-heading">
        <div>
          <h1>Monthly stock audit</h1>
          <p>Retail and back bar · Colombo time</p>
        </div>
      </div>
      <StockViews current="audit" owner />
      <div className="staff-profile" style={{ overflowWrap: "anywhere" }}>
        <section className="workspace-panel workspace-editor">
          <form className="care-fields" action={path}>
            <label className="workspace-field">
              Audit month
              <input
                type="month"
                name="month"
                min="2000-01"
                max={a.current}
                required
                defaultValue={a.month}
                key={a.month}
              />
            </label>
            <button className="workspace-primary">Review month</button>
          </form>
          <h2>
            {a.checked} of {a.total} product locations counted
          </h2>
          <p>
            Coverage uses currently active products available during {a.month}.
            Recounts count once. Archived products remain in the evidence below.
          </p>
          {a.missing.length > 0 && <h3>Missing counts</h3>}
          {a.missing.map((i) => (
            <p key={i.productId + i.location}>
              {a.current === a.month ? (
                <Link
                  className="staff-link"
                  href={"/workspace/stock/valuation?productId=" + i.productId}
                >
                  {title(i)} · Count stock
                </Link>
              ) : (
                title(i)
              )}
            </p>
          ))}
        </section>
        <section className="workspace-panel workspace-editor">
          <h2>Stock value changes</h2>
          <p>
            Signed movement costs in LKR. Unknown costs are excluded from
            totals.
          </p>
          {!a.totals.length && <p>No counts or losses this month.</p>}
          {a.totals.map((t) => (
            <p key={t.kind}>
              <strong>
                {t.kind} · {t.records} entries
              </strong>{" "}
              · LKR {t.known}
              {t.unknown > 0 && " · " + t.unknown + " unvalued"}
            </p>
          ))}
        </section>
        <section className="workspace-panel workspace-editor">
          <h2>Count and loss history</h2>
          {a.entries.map((e) => (
            <article className="workspace-panel" key={e.id}>
              <strong>
                {e.kind} · {title(e)}
              </strong>
              {e.kind === "COUNT" && (
                <p>
                  Expected {e.expected} · Counted {e.counted} {e.unit}
                </p>
              )}
              <p>
                Change {e.variance} {e.unit} ·{" "}
                {e.cost === null ? "Unvalued" : "LKR " + e.cost}
              </p>
              <p>{e.reason}</p>
              <small>
                {stamp.format(new Date(e.at))} · {e.actor}
              </small>
            </article>
          ))}
        </section>
        <nav className="customer-pagination">
          {page > 1 && <Link href={jump(page - 1)}>Previous</Link>}Page {page}
          {a.hasNext && <Link href={jump(page + 1)}>Next</Link>}
        </nav>
      </div>
    </WorkspaceShell>
  );
}
