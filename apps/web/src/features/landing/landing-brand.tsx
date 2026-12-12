import { cache, Suspense } from "react";
import { connection } from "next/server";
import { getSalonBranding } from "@/lib/salon-branding";

const readBranding = cache(async () => {
  await connection();
  return getSalonBranding();
});

async function ConfiguredName() {
  const branding = await readBranding();
  return branding.status === "ready" ? branding.name : "Salon POS";
}

export function LandingWordmark() {
  return (
    <a href="#top" className="logo">
      <span className="mark" aria-hidden="true">
        ✳
      </span>
      <span className="logo-name">
        <Suspense fallback="Salon POS">
          <ConfiguredName />
        </Suspense>
      </span>
    </a>
  );
}

export async function LandingBrandTheme() {
  const branding = await readBranding();
  if (branding.status !== "ready") return null;

  // The server helper only returns validated hex colors.
  return (
    <style>{`.salon-landing { --rail-accent: ${branding.primary}; }`}</style>
  );
}

export async function LandingBrandStatus() {
  const branding = await readBranding();
  if (branding.status === "ready") return null;

  return branding.status === "setup" ? (
    <p className="brand-status">
      Branding setup is pending. Ask your salon administrator to configure it.
    </p>
  ) : (
    <form action="/" method="get" className="brand-status">
      <p>Salon branding is temporarily unavailable.</p>
      <button type="submit">Try again</button>
    </form>
  );
}
