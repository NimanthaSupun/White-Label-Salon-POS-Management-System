"use client";
export function ReceiptInput() {
  return (
    <input
      name="receipt"
      type="file"
      required
      accept="image/jpeg,image/png"
      onChange={(event) => {
        const input = event.currentTarget;
        input.setCustomValidity(
          (input.files?.[0]?.size ?? 0) > 800 * 1024
            ? "Choose a receipt up to 800 KB."
            : "",
        );
        input.reportValidity();
      }}
    />
  );
}
