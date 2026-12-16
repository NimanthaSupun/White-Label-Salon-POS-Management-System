"use client";

export function PrintReceiptButton() {
  return (
    <button
      className="thermal-print-button"
      type="button"
      onClick={() => window.print()}
    >
      Print receipt
    </button>
  );
}
