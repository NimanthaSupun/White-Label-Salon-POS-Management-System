import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";
export type Account = {
  id: string;
  email: string;
  role: string;
  expenseEntry: boolean;
  updatedAt: string;
};
async function toggle(
  id: string,
  enabled: boolean,
  version: string,
  requestId: string,
) {
  "use server";
  const req = await readSessionRequest(),
    session = await getStaffSession(req);
  if (
    session.status !== "ready" ||
    !session.capabilities.includes("finance:manage") ||
    !/^[a-f0-9-]{36}$/.test(id)
  )
    redirect("/workspace");
  const res = await sessionApiRequest(`expense-entry/${id}`, req, {
    method: "POST",
    csrfToken: session.csrfToken,
    body: JSON.stringify({ requestId, enabled, version }),
  });
  redirect(
    "/workspace/finance?view=access&result=" + (res?.ok ? "saved" : "stale"),
  );
}
export function EntryAccess({ accounts }: { accounts: Account[] }) {
  return (
    <section className="workspace-panel workspace-editor">
      <h2>Expense permissions</h2>
      <p>
        Allow staff to submit paid expenses for review and see their own
        history. Only owners can approve, reject or reverse expenses.
      </p>
      {!accounts.length && <p>No active staff accounts.</p>}
      {accounts.map((a) => (
        <form
          className="fin-row"
          key={a.id}
          action={toggle.bind(
            null,
            a.id,
            !a.expenseEntry,
            a.updatedAt,
            randomUUID(),
          )}
        >
          <span>
            {a.email} · {a.role}
          </span>
          <button className="workspace-primary">
            {a.expenseEntry ? "Revoke access" : "Allow submissions"}
          </button>
        </form>
      ))}
    </section>
  );
}
