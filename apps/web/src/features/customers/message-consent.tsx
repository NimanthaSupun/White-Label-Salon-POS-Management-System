import Link from "next/link";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { customerIdPattern, customersPath } from "./customers";
import { customerAccess, readCustomers } from "./customer-access";
async function save(id: string, revision: number, form: FormData) {
  "use server";
  const access = await customerAccess();
  if (!access || !customerIdPattern.test(id)) redirect(customersPath);
  const response = await sessionApiRequest(
    `customers/${id}/messages`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        revision,
        channel: form.get("channel"),
        confirmed: form.has("confirmed"),
      }),
    },
  );
  redirect(
    customersPath +
      "/" +
      id +
      "?messages=1&result=" +
      (response?.ok ? "saved" : "check"),
  );
}
export async function MessageConsent({
  id,
  access,
  saved,
}: {
  id: string;
  access: NonNullable<Awaited<ReturnType<typeof customerAccess>>>;
  saved: unknown;
}) {
  const result = await readCustomers<{
    revision: number;
    channel: string;
    suffix: string | null;
  }>(`customers/${id}/messages`, access.request);
  return (
    <section className="workspace-panel workspace-editor">
      <Link className="customer-link" href={customersPath + "/" + id}>
        ← Customer profile
      </Link>
      {result.status !== "ready" ? (
        <p role="alert">Message preferences unavailable.</p>
      ) : !result.data.suffix ? (
        <p>Save a phone number on the customer profile first.</p>
      ) : (
        <>
          {typeof saved === "string" && (
            <p className="workspace-notice" role="status">
              {saved === "saved"
                ? "Message preference saved."
                : "Review the current number and preference before trying again."}
            </p>
          )}
          <p>
            Simulation only · Phone ending {result.data.suffix}. Applies to new
            bookings, changes, reminders and cancellations. Changing this number
            clears consent.
          </p>
          <form
            key={result.data.revision}
            className="care-fields"
            action={save.bind(null, id, result.data.revision)}
          >
            <label className="workspace-field">
              Appointment notifications
              <select
                required
                name="channel"
                defaultValue={result.data.channel}
              >
                <option value="OFF">Off</option>
                <option value="SMS">SMS</option>
                <option value="WHATSAPP">WhatsApp</option>
              </select>
            </label>
            <label className="care-consent">
              <input required type="checkbox" name="confirmed" /> I verified the
              customer’s choice for this number. Saving clears pending messages.
            </label>
            <button className="workspace-primary">
              Save message preference
            </button>
          </form>
        </>
      )}
    </section>
  );
}
