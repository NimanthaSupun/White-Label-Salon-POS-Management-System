import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  inventoryAccess,
  readInventory,
} from "@/features/inventory/inventory-access";
import { sessionApiRequest } from "@/features/auth/session";
import { StockViews } from "@/features/inventory/stock-views";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";

export const instant = false;
export const metadata = { title: "Service recipes | Salon POS" };
const path = "/workspace/stock/recipes";
type Product = { id: string; name: string; sku: string; unit: string };
type Report = {
  enabled: boolean;
  today: string;
  products: Product[];
  services: { id: string; name: string; code: string }[];
  versions: {
    id: string;
    service: string;
    product: string;
    sku: string;
    effectiveOn: string;
    quantity: string;
    unit: string;
    reason: string;
  }[];
  entries: {
    id: string;
    at: string;
    service?: string;
    receipt?: string;
    product: string;
    sku: string;
    standard?: string;
    actual: string;
    unit: string;
    reason?: string;
    batches: { number: string | null; quantity: string }[];
  }[];
};

async function save(
  operation: "recipes" | "waste",
  requestId: string,
  form: FormData,
) {
  "use server";
  const access = await inventoryAccess();
  if (!access?.session.capabilities.includes("inventory:valuation"))
    redirect("/workspace/stock");
  const response = await sessionApiRequest(
    operation === "recipes" ? "stock/recipes" : "stock/waste",
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        requestId,
        productId: form.get("productId"),
        quantity: form.get("quantity"),
        reason: form.get("reason"),
        confirmed: form.has("confirmed"),
        ...(operation === "recipes"
          ? {
              serviceId: form.get("serviceId"),
              effectiveOn: form.get("effectiveOn"),
            }
          : {}),
      }),
    },
  );
  if (!response?.ok) redirect(path + "?error=1");
  revalidatePath("/workspace/stock", "layout");
  redirect(path + "?saved=" + operation);
}

function Entry({ data, waste = false }: { data: Report; waste?: boolean }) {
  return (
    <section className="workspace-panel workspace-editor catalog-editor">
      <h2>{waste ? "Record waste" : "Set an ingredient"}</h2>
      <p>
        {waste
          ? "Waste removes expired stock first. Record spills or disposal separately from service use."
          : "Add one ingredient per product. A later entry for the same start date replaces the earlier rate. Enter zero to stop using an ingredient."}
      </p>
      <form
        className="workspace-editor"
        action={save.bind(null, waste ? "waste" : "recipes", randomUUID())}
      >
        {!waste && (
          <>
            <label htmlFor="service">Service</label>
            <select id="service" name="serviceId" required defaultValue="">
              <option value="">Select service</option>
              {data.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.code}
                </option>
              ))}
            </select>
            <label htmlFor="start">Effective from</label>
            <input
              type="date"
              name="effectiveOn"
              id="start"
              required
              defaultValue={data.today}
              min={data.today}
            />
          </>
        )}
        <label htmlFor={waste ? "waste" : "ingredient"}>Back-bar product</label>
        <select
          name="productId"
          id={waste ? "waste" : "ingredient"}
          required
          defaultValue=""
        >
          <option value="">Select product and unit</option>
          {data.products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.sku} ({p.unit})
            </option>
          ))}
        </select>
        <label>
          {waste ? "Quantity wasted" : "Quantity per service"} in selected units
          <input
            name="quantity"
            type="number"
            step="0.001"
            min={waste ? "0.001" : "0"}
            required
          />
        </label>
        <label>
          Reason
          <input name="reason" minLength={3} maxLength={250} required />
        </label>
        <label>
          <input type="checkbox" name="confirmed" required /> I checked the
          product, unit and amount
        </label>
        <button type="submit" className="primary-button">
          {waste ? "Record waste" : "Save ingredient"}
        </button>
      </form>
    </section>
  );
}

export default async function Recipes({
  searchParams,
}: PageProps<"/workspace/stock/recipes">) {
  const [access, query] = await Promise.all([inventoryAccess(), searchParams]);
  if (!access) return <WorkspaceUnavailable path={path} />;
  if (!access.session.capabilities.includes("inventory:valuation"))
    redirect("/workspace/stock");
  const result = await readInventory<Report>("stock/recipes", access.request);
  if (result.status !== "ready") return <WorkspaceUnavailable path={path} />;
  const data = result.data;
  return (
    <WorkspaceShell section="stock" {...access.session}>
      <div className="workspace-heading">
        <h1>Service recipes</h1>
        <p>
          Posting a sale deducts the ingredients effective that day. Refunding a
          service leaves used materials deducted.
        </p>
      </div>
      <StockViews owner current="recipes" />
      {query.error && (
        <p role="alert" className="workspace-notice workspace-error">
          Check dates, amounts and back-bar stock. Review history before
          retrying.
        </p>
      )}
      {query.saved && (
        <p role="status" className="workspace-notice">
          {query.saved === "waste" ? "Waste recorded" : "Ingredient saved"}
        </p>
      )}
      {!data.enabled ? (
        <p>Back-bar writes are limited to development and test.</p>
      ) : !data.products.length ? (
        <p>
          Transfer a product to the back bar under Valuation &amp; counts to set
          its unit first.
        </p>
      ) : (
        <>
          <Entry data={data} />
          <section
            className="workspace-panel workspace-editor"
            style={{ overflowWrap: "anywhere" }}
          >
            <h2>Ingredient history</h2>
            {!data.versions.length && <p>No ingredients configured.</p>}
            {data.versions.map((v) => (
              <p key={v.id}>
                <strong>
                  {v.effectiveOn} · {v.service}
                </strong>
                <br />
                {v.product} ({v.sku}) · {v.quantity} {v.unit} · {v.reason}
              </p>
            ))}
          </section>
          <Entry data={data} waste />
          <section
            className="workspace-panel workspace-editor"
            style={{ overflowWrap: "anywhere" }}
          >
            <h2>Last 50 usage and waste entries</h2>
            {!data.entries.length && <p>No materials recorded.</p>}
            {data.entries.map((e) => (
              <article key={e.id}>
                <strong>
                  {e.service ? e.service + " · Receipt " + e.receipt : "Waste"}{" "}
                  ·{" "}
                  {new Date(e.at).toLocaleString("en-GB", {
                    timeZone: "Asia/Colombo",
                  })}
                </strong>
                <p>
                  {e.product} ({e.sku}) ·{" "}
                  {e.standard &&
                    "Standard " + e.standard + " " + e.unit + " · "}
                  Actual {e.actual} {e.unit}
                </p>
                <p>
                  {e.batches
                    .map(
                      (b) =>
                        "Batch " + (b.number ?? "unknown") + " × " + b.quantity,
                    )
                    .join(", ")}
                </p>
                {e.reason && <p>{e.reason}</p>}
              </article>
            ))}
          </section>
        </>
      )}
    </WorkspaceShell>
  );
}
