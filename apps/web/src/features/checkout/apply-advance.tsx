"use client";
import { useState } from "react";
import { paymentAmountPattern } from "./checkout";
function cents(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
}
function money(value: bigint) {
  return (
    String(value / BigInt(100)) +
    "." +
    String(value % BigInt(100)).padStart(2, "0")
  );
}
export function ApplyAdvance({
  available,
  total,
  points,
}: {
  available: string;
  total: string;
  points: string;
}) {
  const [advance, setAdvance] = useState("");
  const [voucher, setVoucher] = useState("");
  const [used, setUsed] = useState("");
  const positive = (s: string) =>
    s === ""
      ? BigInt(0)
      : new RegExp("^" + paymentAmountPattern + "$").test(s) &&
          cents(s) > BigInt(0)
        ? cents(s)
        : -BigInt(1);
  const credit = positive(advance),
    gift = positive(voucher);
  const count = !used
    ? BigInt(0)
    : /^[1-9][0-9]{0,13}$/.test(used)
      ? BigInt(used)
      : -BigInt(1);
  const due = cents(total) - count - gift - credit;
  const max = cents(total) < cents(available) ? cents(total) : cents(available);
  const valid =
    credit >= BigInt(0) &&
    credit <= max &&
    gift >= BigInt(0) &&
    count >= BigInt(0) &&
    count <= BigInt(points) &&
    due >= BigInt(0);
  return (
    <>
      {max > BigInt(0) && (
        <fieldset className="checkout-payment-method">
          <legend>Customer advance · LKR {available} available</legend>
          <label className="workspace-field">
            Apply advance (LKR)
            <input
              name="advance"
              inputMode="decimal"
              pattern={paymentAmountPattern}
              value={advance}
              onChange={(e) => setAdvance(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="customer-link"
            onClick={() => setAdvance(money(max))}
          >
            Apply LKR {money(max)}
          </button>
        </fieldset>
      )}
      <details className="checkout-payment-method">
        <summary>Use a gift voucher</summary>
        <label className="workspace-field">
          Gift code
          <input
            type="password"
            autoComplete="off"
            name="voucherCode"
            maxLength={32}
            pattern="[A-Fa-f0-9]{32}"
            required={!!voucher}
          />
        </label>
        <label className="workspace-field">
          Voucher amount (LKR)
          <input
            name="voucherAmount"
            inputMode="decimal"
            pattern={paymentAmountPattern}
            value={voucher}
            onChange={(e) => setVoucher(e.target.value)}
          />
        </label>
      </details>
      {points !== "0" && (
        <label className="workspace-field">
          Use loyalty points · {points} available (100 = LKR 1)
          <input
            name="points"
            inputMode="numeric"
            pattern="[1-9][0-9]{0,13}"
            value={used}
            onChange={(e) => setUsed(e.target.value)}
          />
        </label>
      )}
      {(advance || voucher || used) && (
        <strong aria-live="polite">
          {valid
            ? "Remaining to collect · LKR " + money(due)
            : "Check the available balances and invoice total."}
        </strong>
      )}
    </>
  );
}
