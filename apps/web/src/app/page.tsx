import { Suspense } from "react";
import { connection } from "next/server";
import { getSalonBranding } from "@/lib/salon-branding";

async function SalonBranding() {
  await connection();
  const branding = await getSalonBranding();

  if (branding.status !== "ready") {
    return (
      <>
        <h1 className="text-2xl font-semibold">Salon POS</h1>
        {branding.status === "setup" ? (
          <p className="mt-3 text-slate-600">
            Setup required. Ask your administrator to configure salon branding.
          </p>
        ) : (
          <>
            <p className="mt-3 text-slate-600">
              Salon branding is temporarily unavailable.
            </p>
            <form action="/" method="get" className="mt-4">
              <button
                type="submit"
                className="min-h-11 rounded-lg border border-slate-300 px-4 font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700"
              >
                Try again
              </button>
            </form>
          </>
        )}
      </>
    );
  }

  return (
    <>
      <div className="mb-6 flex h-2 overflow-hidden rounded-full" aria-hidden="true">
        <span className="w-3/4" style={{ backgroundColor: branding.primary }} />
        <span className="w-1/4" style={{ backgroundColor: branding.secondary }} />
      </div>
      <h1 className="text-3xl font-semibold [overflow-wrap:anywhere] sm:text-4xl">
        {branding.name}
      </h1>
      <p className="mt-3 text-slate-600">Salon POS · In development</p>
    </>
  );
}

export default function Home() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-100 p-4 sm:p-8">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-slate-950 shadow-sm sm:p-10">
        <Suspense fallback={<p role="status">Loading salon branding…</p>}>
          <SalonBranding />
        </Suspense>
      </section>
    </main>
  );
}
