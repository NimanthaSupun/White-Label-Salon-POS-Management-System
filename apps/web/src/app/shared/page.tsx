import { OpenDocument } from "./open-document";
export const metadata = {
  title: "Private document",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default function Shared() {
  return (
    <main className="mx-auto my-10 w-full max-w-lg px-4">
      <section className="workspace-panel p-6">
        <OpenDocument />
      </section>
    </main>
  );
}
