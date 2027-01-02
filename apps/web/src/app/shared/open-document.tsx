"use client";
import { useState } from "react";
import { TaxBreakdown } from "@/features/checkout/tax-breakdown";
import type { PrintableReceipt } from "@/features/checkout/checkout";
type Receipt = Pick<
  PrintableReceipt,
  | "tax"
  | "currency"
  | "receiptNumber"
  | "postedAt"
  | "total"
  | "subtotal"
  | "totalDiscount"
> & {
  business?: string;
  lines: {
    name: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
  }[];
};
export function OpenDocument() {
  const [r, setReceipt] = useState<Receipt>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function open() {
    const match = /^#(receipt|payslip)\/([A-Za-z0-9_-]{43})$/.exec(
      location.hash,
    );
    if (!match) return setStatus("Invalid link.");
    const [, kind, token] = match;
    setBusy(true);
    try {
      const response = await fetch("/shared/document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, token, operation: "open" }),
      });
      if (response.status === 401)
        return setStatus(
          "Sign in with your employee account in another tab, then try again.",
        );
      if (response.status === 429)
        return setStatus("Too many attempts. Try again in a minute.");
      if (response.status >= 500) throw new Error();
      if (!response.ok)
        return setStatus(
          "This link is unavailable. Check your account or request a new link.",
        );
      if (kind === "receipt") setReceipt(await response.json());
      else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await response.blob());
        a.download = "payslip.pdf";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        setStatus("Download requested. This link has been used.");
      }
      history.replaceState(null, "", "/shared");
    } catch {
      setStatus("Connection failed. Retry or request a new link.");
    } finally {
      setBusy(false);
    }
  }
  if (!r)
    return (
      <>
        <h1 className="text-xl font-semibold">Private document</h1>
        <p className="my-4">
          For a one-time payslip download,{" "}
          <a
            className="underline"
            href="/login"
            target="_blank"
            rel="noreferrer"
          >
            sign in
          </a>{" "}
          first. Receipts open without signing in.
        </p>
        <button className="workspace-primary" disabled={busy} onClick={open}>
          {busy ? "Opening…" : "Open document"}
        </button>
        <p role="status">{status}</p>
      </>
    );
  return (
    <>
      <h1 className="text-xl font-semibold">{r.business}</h1>
      <p>
        Receipt {r.receiptNumber} · {r.currency}
      </p>
      <p>
        {new Date(r.postedAt).toLocaleString("en-LK", {
          timeZone: "Asia/Colombo",
        })}{" "}
        (Colombo)
      </p>
      {r.lines.map((l, i) => (
        <div className="border-b py-3 break-words" key={i}>
          {l.name}
          <div className="flex justify-between">
            <span>
              {l.quantity} × {l.unitPrice}
            </span>
            <span>{l.lineTotal}</span>
          </div>
        </div>
      ))}
      <p className="mt-4">Subtotal · {r.subtotal}</p>
      <p>Discount · {r.totalDiscount}</p>
      <TaxBreakdown sale={r} />
      <strong>
        Total · {r.currency} {r.total}
      </strong>
      <div className="mt-5 print:hidden">
        <button className="workspace-primary" onClick={() => window.print()}>
          Print receipt
        </button>
      </div>
    </>
  );
}
