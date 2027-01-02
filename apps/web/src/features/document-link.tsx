"use client";
import { useState } from "react";
export function DocumentLink({
  kind,
  id,
}: {
  kind: "receipt" | "payslip";
  id: string;
}) {
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const receipt = kind === "receipt";
  async function manage(action: "issue" | "revoke") {
    setBusy(true);
    setUrl("");
    setMessage("");
    try {
      const response = await fetch("/shared/document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          id,
          operation: "manage",
          action,
          confirmed: action === "issue",
        }),
      });
      if (!response.ok) {
        setMessage(
          response.status === 404
            ? receipt
              ? "Only original receipts without reversals can be shared."
              : "A paid draft and an active linked employee account are required."
            : "Could not update the link. Check your access and retry.",
        );
        return;
      }
      if (action === "revoke") {
        setMessage("Link revoked.");
        return;
      }
      const { token, expiresAt } = await response.json();
      setUrl(window.location.origin + "/shared#" + kind + "/" + token);
      setMessage(
        "Expires " +
          new Date(expiresAt).toLocaleString() +
          ". No message sent.",
      );
    } catch {
      setMessage("Connection lost. Revoke or create a replacement link.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="workspace-panel my-4 p-4">
      <summary className="cursor-pointer font-semibold">Share {kind}</summary>
      <p className="my-3">
        {receipt
          ? "Anyone with the link can view this receipt for 24 hours."
          : "Only the linked employee can download once within one hour after signing in."}{" "}
        Creating a link replaces the previous one.
      </p>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void manage("issue");
        }}
      >
        <label>
          <input type="checkbox" required /> I verified the recipient and have
          permission to share.
        </label>
        <div className="flex flex-wrap gap-4">
          <button className="workspace-primary" disabled={busy}>
            Create link
          </button>
          <button
            type="button"
            className="catalog-link"
            disabled={busy}
            onClick={() => manage("revoke")}
          >
            Revoke link
          </button>
        </div>
        {url && (
          <>
            <input
              aria-label="Private link"
              className="w-full min-w-0 border rounded p-2"
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              className="catalog-link"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setMessage("Copied. Share only with the verified recipient.");
                } catch {
                  setMessage("Select and copy the link manually.");
                }
              }}
            >
              Copy link
            </button>
          </>
        )}
        <p role="status">{message}</p>
      </form>
    </details>
  );
}
