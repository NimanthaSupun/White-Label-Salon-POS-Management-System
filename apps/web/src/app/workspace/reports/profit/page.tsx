import Link from "next/link";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
import {
  WorkspaceShell,
  WorkspaceUnavailable,
} from "@/features/workspace/workspace-shell";
import { time } from "../../finance/controls";
import "../../finance/finance.css";
import "./profit.css";
export const instant = false;
export const metadata = { title: "Profit and loss | Salon POS" };
const path = "/workspace/reports/profit";
type Report = {
  salon: string;
  currency: string;
  timezone: string;
  from: string;
  to: string;
  scope: string;
  version: string;
  generatedAt: string;
  sections: { title: string; columns: string[]; rows: string[][] }[];
  warnings: string[];
  notes: string[];
};
function format(value: string) {
  return value.replace(
    /^(-?\d+)(\.\d+)$/,
    (_, whole: string, part: string) =>
      whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
      part.replace(/0+$/, "").padEnd(3, "0"),
  );
}
export default async function Profit({
  searchParams,
}: PageProps<"/workspace/reports/profit">) {
  const req = await readSessionRequest(),
    session = await getStaffSession(req);
  if (session.status === "unavailable")
    return <WorkspaceUnavailable path={path} />;
  if (session.status !== "ready") redirect("/login");
  if (!session.capabilities.includes("finance:manage")) redirect("/workspace");
  const q = await searchParams;
  const params = new URLSearchParams({
    scope: q.scope === "day" ? "day" : "month",
  });
  if (typeof q.date === "string") params.set("date", q.date);
  const res = await sessionApiRequest(`reports/profit?${params}`, req);
  if (!res || res.status >= 500) return <WorkspaceUnavailable path={path} />;
  const r = res.ok ? ((await res.json()) as Report) : null;
  if (!r)
    return (
      <WorkspaceShell section="profit" {...session}>
        <p role="alert">
          Select today or an earlier date. <Link href={path}>Reset report</Link>
        </p>
      </WorkspaceShell>
    );
  const query = new URLSearchParams({
    scope: r.scope,
    date: r.from,
    version: r.version,
  });
  return (
    <WorkspaceShell section="profit" {...session}>
      <div className="workspace-heading">
        <div>
          <h1>Profit and loss</h1>
          <p>
            {r.salon} · {r.currency} · {r.timezone}
          </p>
        </div>
      </div>
      <div className="finance workspace-editor profit-report">
        <section className="workspace-panel workspace-editor">
          <form className="fin-row" action={path}>
            <label className="workspace-field">
              Period
              <select name="scope" defaultValue={r.scope}>
                <option value="day">Selected day</option>
                <option value="month">Month containing date</option>
              </select>
            </label>
            <label className="workspace-field">
              Date
              <input type="date" name="date" required defaultValue={r.to} />
            </label>
            <button className="workspace-primary">Review results</button>
          </form>
          <div className="fin-row">
            <strong>
              {r.from} – {r.to}
            </strong>
            {["pdf", "xlsx"].map((f) => (
              <form
                key={f}
                method="post"
                action={path + "/export?" + query + "&format=" + f}
              >
                <button className="workspace-primary">
                  {f === "pdf" ? "Download PDF" : "Download Excel"}
                </button>
              </form>
            ))}
          </div>
          <small>Generated {time(r.generatedAt)} · Management estimate</small>
        </section>
        {r.warnings.length > 0 && (
          <aside className="workspace-notice" role="status">
            <strong>Incomplete figures</strong>
            <ul>
              {r.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </aside>
        )}
        {r.sections.map((s) => (
          <section key={s.title} className="workspace-panel workspace-editor">
            <h2>{s.title}</h2>
            {s.rows.length ? (
              <div
                className="profit-scroll"
                tabIndex={0}
                role="region"
                aria-label={s.title}
              >
                <table>
                  <thead>
                    <tr>
                      {s.columns.map((c) => (
                        <th scope="col" key={c}>
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((row, i) => (
                      <tr key={i}>
                        {row.map((v, j) => (
                          <td key={j}>
                            {j === 0 || (j === 1 && s.columns.length === 7)
                              ? v
                              : format(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No entries for this period.</p>
            )}
          </section>
        ))}
        <section className="workspace-panel workspace-editor">
          <h2>How the figures are calculated</h2>
          {r.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
          <Link href="/workspace/reports/sales">Review sales and tenders</Link>
        </section>
      </div>
    </WorkspaceShell>
  );
}
