import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { readCustomers, type customerAccess } from "./customer-access";
import { saveCare } from "./customer-actions";
import { customersPath } from "./customers";

type RecordData = {
  revision: string;
  archived: boolean;
  page: number;
  hasNext: boolean;
  profile: {
    birthDate: string | null;
    allergies: string | null;
    skinNotes: string | null;
    consentAt: string;
  } | null;
  items: {
    id: string;
    startsAt: string;
    serviceNameSnapshot: string;
    staff: { displayName: string };
    treatment: {
      formula: string | null;
      colourCode: string | null;
      notes: string | null;
      consentAt: string;
    } | null;
  }[];
};
const messages = new Map([
  ["profile", "Private profile saved."],
  ["treatment", "Treatment saved."],
  ["withdraw", "Private details removed."],
  [
    "stale",
    "This customer changed. Review the latest details before saving again.",
  ],
  [
    "invalid",
    "Check the date, consent and details. At least one field must be filled in.",
  ],
  [
    "failed",
    "Could not confirm the change. Check the current record before retrying.",
  ],
]);
const date = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});
function Consent({ label }: { label: string }) {
  return (
    <>
      <label className="care-consent">
        <input required type="checkbox" name="consent" />
        The customer agreed to store these details for salon care.
      </label>
      <button type="submit" className="workspace-primary">
        {label}
      </button>
    </>
  );
}
function Notes({
  name,
  label,
  value,
  max = 1000,
}: {
  name: string;
  label: string;
  value?: string | null;
  max?: number;
}) {
  return (
    <label className="workspace-field">
      {label}
      <textarea
        name={name}
        maxLength={max}
        rows={3}
        spellCheck={false}
        defaultValue={value ?? ""}
      />
    </label>
  );
}
export async function CustomerCare({
  access,
  id,
  page,
  result,
}: {
  access: NonNullable<Awaited<ReturnType<typeof customerAccess>>>;
  id: string;
  page: string;
  result?: string;
}) {
  const path = `${customersPath}/${id}`;
  const response = await readCustomers<RecordData>(
    `customers/${id}/care?page=${/^[1-9]\d{0,5}$/.test(page) ? page : "1"}`,
    access.request,
  );
  if (response.status !== "ready")
    return (
      <p role="alert">
        Could not load private details. <Link href={path}>Close</Link>
      </p>
    );
  const {
    profile,
    archived,
    revision,
    items,
    hasNext,
    page: n,
  } = response.data;
  const action = saveCare.bind(null, id, revision, n);
  const notice = messages.get(result ?? "");
  return (
    <div className="customer-profile">
      <div className="customer-heading">
        <h2>
          <LockKeyhole size={18} aria-hidden /> Private care record
        </h2>
        <Link className="customer-link" href={path}>
          Close private record
        </Link>
      </div>
      {notice && (
        <p className="workspace-notice" role="status">
          {notice}
        </p>
      )}
      <section className="workspace-panel care-fields">
        <h2>Customer preferences and sensitivities</h2>
        <p>
          Owner only. Record only what the customer agrees to share. Viewing and
          editing this record is logged. Save one section at a time. Saving
          reloads the entire record.
        </p>
        {profile && (
          <small>
            Consent confirmed {date.format(new Date(profile.consentAt))}
          </small>
        )}
        <form autoComplete="off" action={action.bind(null, "profile", null)}>
          <fieldset disabled={archived} className="care-fields">
            <label className="workspace-field">
              Date of birth
              <input
                type="date"
                name="birthDate"
                defaultValue={profile?.birthDate?.slice(0, 10) ?? ""}
              />
            </label>
            <Notes
              name="allergies"
              label="Allergies"
              value={profile?.allergies}
            />
            <Notes
              name="skinNotes"
              label="Skin notes"
              value={profile?.skinNotes}
            />
            {!archived && <Consent label="Save private profile" />}
          </fieldset>
        </form>
      </section>
      <h2>Completed treatments</h2>
      {!items.length && <p>No completed appointment services on this page.</p>}
      {items.map((item) => (
        <section key={item.id} className="workspace-panel care-fields">
          <h3>
            {item.serviceNameSnapshot} · {item.staff.displayName}
          </h3>
          <p>{date.format(new Date(item.startsAt))}</p>
          {item.treatment && (
            <small>
              Consent confirmed{" "}
              {date.format(new Date(item.treatment.consentAt))}
            </small>
          )}
          <form
            action={action.bind(null, "treatment", item.id)}
            autoComplete="off"
          >
            <fieldset disabled={archived} className="care-fields">
              <Notes
                name="formula"
                label="Treatment formula"
                value={item.treatment?.formula}
              />
              <label className="workspace-field">
                Hair colour code
                <input
                  name="colourCode"
                  maxLength={100}
                  defaultValue={item.treatment?.colourCode ?? ""}
                />
              </label>
              <Notes
                name="notes"
                label="Service notes"
                max={1500}
                value={item.treatment?.notes}
              />
              {!archived && <Consent label="Save treatment" />}
            </fieldset>
          </form>
        </section>
      ))}
      <nav className="customer-pagination" aria-label="Treatment pages">
        {n > 1 && (
          <Link prefetch={false} href={path + "?care=" + (n - 1)}>
            Previous treatments
          </Link>
        )}
        {hasNext && (
          <Link prefetch={false} href={path + "?care=" + (n + 1)}>
            Older treatments
          </Link>
        )}
      </nav>
      <details className="workspace-panel">
        <summary>Withdraw consent and remove private details</summary>
        <form
          action={action.bind(null, "withdraw", null)}
          className="care-fields"
        >
          <label className="care-consent">
            <input type="checkbox" name="confirmed" required />
            Remove the date of birth, allergies, skin notes and all treatment
            details across every page. This cannot be undone. Appointments and
            sales will remain.
          </label>
          <button type="submit" className="workspace-primary">
            Remove private details
          </button>
        </form>
      </details>
    </div>
  );
}
