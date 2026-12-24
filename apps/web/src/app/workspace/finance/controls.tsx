import Link from "next/link";
import { randomUUID } from "node:crypto";
import { save } from "./actions";
export const path = "/workspace/finance";
export const label = (s: string) => s.replaceAll("_", " ").toLowerCase();
export const time = (s: string) =>
  new Date(s).toLocaleString("en-GB", {
    timeZone: "Asia/Colombo",
    dateStyle: "medium",
    timeStyle: "short",
  });
export function money(value: string) {
  const [whole, part = ""] = value.split(".");
  return (
    whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + part.padEnd(2, "0")
  );
}
export function action(
  op: Parameters<typeof save>[0],
  item?: { id: string; revision: number },
) {
  return save.bind(null, op, item?.id ?? "", item?.revision ?? 0, randomUUID());
}
export function Amount({
  name = "amount",
  title = "Amount",
  value,
}: {
  name?: string;
  title?: string;
  value?: string;
}) {
  return (
    <label className="workspace-field">
      {title} (LKR)
      <input
        name={name}
        defaultValue={value}
        inputMode="decimal"
        pattern="[0-9]{1,12}([.][0-9]{1,2})?"
        required
      />
    </label>
  );
}
export function Reason() {
  return (
    <label className="workspace-field">
      Reason
      <input name="reason" required minLength={3} maxLength={250} />
    </label>
  );
}
export function Confirm({ title }: { title: string }) {
  return (
    <label>
      <input type="checkbox" required name="confirmed" /> {title}
    </label>
  );
}
export function Pages({
  page,
  hasNext,
  params,
  view,
}: {
  page: number;
  hasNext: boolean;
  params: URLSearchParams;
  view: string;
}) {
  function target(n: number) {
    const q = new URLSearchParams(params);
    q.set("page", String(n));
    q.set("view", view);
    return path + "?" + q;
  }
  return (
    <nav className="fin-row">
      {page > 1 && <Link href={target(page - 1)}>Previous</Link>}Page {page}
      {hasNext && <Link href={target(page + 1)}>Next</Link>}
    </nav>
  );
}
