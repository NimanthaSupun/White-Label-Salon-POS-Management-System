"use client";
import { useActionState } from "react";
import { paymentAmountPattern } from "@/features/checkout/checkout";

export function IssueVoucher({
  issue,
  today,
  back,
}: {
  issue: (previous: string, form: FormData) => Promise<string>;
  today: string;
  back: string;
}) {
  const [code, action, pending] = useActionState(issue, "");
  if (code === "unknown")
    return (
      <p role="alert">
        Could not confirm issuance. <a href={back}>Check the voucher history</a>{" "}
        before retrying. Cancel an issued voucher if its code is lost.
      </p>
    );
  if (code)
    return (
      <div className="workspace-notice" role="status">
        <strong>Copy the gift code now</strong>
        <p>Anyone with this code can spend it. It will only be shown once.</p>
        <code style={{ overflowWrap: "anywhere", userSelect: "all" }}>
          {code}
        </code>
        <p>
          <a href={back}>Hide code and refresh balances</a>
        </p>
      </div>
    );
  return (
    <form action={action} className="care-fields" autoComplete="off">
      <label className="workspace-field">
        Voucher value (LKR)
        <input
          name="amount"
          required
          inputMode="decimal"
          pattern={paymentAmountPattern}
        />
      </label>
      <label className="workspace-field">
        Valid through
        <input type="date" min={today} required name="expiresOn" />
      </label>
      <label className="care-consent">
        <input type="checkbox" name="confirmed" required />
        Exchange this customer’s available advance for a transferable gift
        voucher.
      </label>
      <button className="workspace-primary" disabled={pending}>
        Issue gift voucher
      </button>
    </form>
  );
}
