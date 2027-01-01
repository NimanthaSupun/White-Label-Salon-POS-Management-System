import Link from "next/link";
import {
  path,
  action,
  Amount,
  Confirm,
  Reason,
  money,
  time,
  label,
  Pages,
} from "./controls";
const columns = [
  "collections",
  "advances",
  "payouts",
  "refunds",
  "voids",
  "expenses",
  "reversals",
  "net",
] as const;
export type Report = {
  date: string;
  totals: Record<(typeof columns)[number] | "method", string>[];
  unassigned: {
    kind: string;
    sourceId: string;
    amount: string;
    occurredAt: string;
  }[];
  late: { id: string; postedAt: string; amount: string; method: string }[];
};
export function Daily({ data }: { data: Report }) {
  return (
    <section className="workspace-panel workspace-editor">
      <form className="fin-row">
        <label className="workspace-field">
          Salon date (Colombo)
          <input type="date" name="date" defaultValue={data.date} required />
        </label>
        <button className="workspace-primary">Show day</button>
        <Link href={path}>Today</Link>
      </form>
      <h2>Recorded movement · LKR</h2>
      <p>
        Collections and new advances less payouts, refunds, voids and paid
        expenses, plus expense reversals. Drawer transfers are excluded. Use the
        drawer tab to check cash on hand.
      </p>
      <MovementCards totals={data.totals} />
      {data.unassigned.length > 0 && (
        <p role="alert">
          Drawer counts exclude the cash entries below. Review them separately.
        </p>
      )}
      <h3>Unassigned cash · {data.unassigned.length}</h3>
      {data.unassigned.map((m) => (
        <div className="fin-line" key={m.kind + m.sourceId}>
          <span>
            {label(m.kind)} · {time(m.occurredAt)} · {m.sourceId}
          </span>
          <strong>{money(m.amount)}</strong>
        </div>
      ))}
      <h3>Expenses posted after this day · {data.late.length}</h3>
      {data.late.map((e) => (
        <Link key={e.id} href={path + "?view=expenses&id=" + e.id}>
          {time(e.postedAt)} · {label(e.method)} · {money(e.amount)}
        </Link>
      ))}
    </section>
  );
}
type Summary = {
  id: string;
  openedAt: string;
  closedAt: string | null;
  opening: string;
  counted: string | null;
  expected: string;
  variance: string | null;
  notes: string | null;
};
export type Drawer = Summary & {
  revision: number;
  opener: { email: string };
  closer: { email: string } | null;
  totals: { kind: string; amount: string }[];
  movements: {
    id: string;
    occurredAt: string;
    kind: string;
    amount: string;
    reason: string | null;
    actor: { email: string } | null;
  }[];
};
export type History = {
  open: Drawer | null;
  items: Summary[];
  page: number;
  hasNext: boolean;
};
export function Session({ drawer: d }: { drawer: Drawer }) {
  return (
    <>
      <section className="workspace-panel workspace-editor">
        <h2>{d.closedAt ? "Closed" : "Active"} drawer · LKR</h2>
        <p>
          Opened {time(d.openedAt)} by {d.opener.email}
        </p>
        <div className="fin-line">
          Opening float<strong>{money(d.opening)}</strong>
        </div>
        {d.totals.map((t) => (
          <div className="fin-line" key={t.kind}>
            {label(t.kind)}
            <strong>{money(t.amount)}</strong>
          </div>
        ))}
        <h3>Expected cash · {money(d.expected)}</h3>
        {d.closedAt && (
          <>
            <p>
              Closed {time(d.closedAt)} by {d.closer?.email} · {d.notes}
            </p>
            <strong>
              Counted {money(d.counted!)} · Variance {money(d.variance!)}
            </strong>
          </>
        )}
      </section>
      {!d.closedAt && (
        <>
          <form
            className="workspace-panel workspace-editor"
            action={action("movements", d)}
          >
            <h2>Record cash movement</h2>
            <p>
              Enter a positive amount. Deposits and withdrawals remove cash from
              the drawer.
            </p>
            <div className="fin-grid">
              <label className="workspace-field">
                Movement
                <select name="kind" required defaultValue="">
                  <option value="">Choose movement</option>
                  <option value="ADDITION">+ Addition</option>
                  <option value="DEPOSIT">− Bank deposit</option>
                  <option value="WITHDRAWAL">− Withdrawal</option>
                  <option value="ADJUST_UP">+ Adjustment</option>
                  <option value="ADJUST_DOWN">− Adjustment</option>
                </select>
              </label>
              <Amount />
              <Reason />
            </div>
            <button className="workspace-primary">Record movement</button>
          </form>
          <form
            className="workspace-panel workspace-editor"
            action={action("close", d)}
          >
            <h2>Close drawer</h2>
            <Amount name="counted" title="Counted cash" />
            <label className="workspace-field">
              Closing notes (optional)
              <input name="notes" maxLength={250} />
            </label>
            <Confirm title="I counted the cash and confirm this final close." />
            <button className="workspace-primary">Close drawer</button>
          </form>
        </>
      )}
      <section className="workspace-panel workspace-editor">
        <h2>Latest 50 movements</h2>
        {d.movements.map((m) => (
          <div className="fin-line" key={m.id}>
            <span>
              {time(m.occurredAt)} · {label(m.kind)} · {m.actor?.email}{" "}
              {m.reason}
            </span>
            <strong>{money(m.amount)}</strong>
          </div>
        ))}
      </section>
    </>
  );
}
export function Drawers({
  data,
  params,
}: {
  data: History;
  params: URLSearchParams;
}) {
  return (
    <>
      {data.open ? (
        <Session drawer={data.open} />
      ) : (
        <form
          className="workspace-panel workspace-editor"
          action={action("open")}
        >
          <h2>Open shared drawer</h2>
          <p>
            Cash transactions outside a session appear separately in the daily
            report.
          </p>
          <Amount name="opening" title="Opening float" />
          <button className="workspace-primary">Open drawer</button>
        </form>
      )}
      <section className="workspace-panel workspace-editor">
        <h2>Closed drawers</h2>
        {data.items.map((d) => (
          <Link
            key={d.id}
            className="fin-line"
            href={path + "?view=drawer&id=" + d.id}
          >
            {time(d.closedAt!)} · Variance LKR {money(d.variance!)}
          </Link>
        ))}
        <Pages {...data} params={params} view="drawer" />
      </section>
    </>
  );
}

export function MovementCards({ totals }: Pick<Report, "totals">) {
  return (
    <div className="fin-grid">
      {totals.map((row) => (
        <article key={row.method}>
          <h3>{label(row.method)}</h3>
          {columns.map((key) => (
            <div key={key} className="fin-line">
              <span>
                {key === "reversals" ? "Expense reversals" : label(key)}
              </span>
              <strong>{money(row[key])}</strong>
            </div>
          ))}
        </article>
      ))}
    </div>
  );
}
