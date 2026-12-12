import { readSalonBranding } from "@/lib/salon-branding";

export async function LandingBrandTheme() {
  const branding = await readSalonBranding();
  if (branding.status !== "ready") return null;

  // The server helper only returns validated hex colors.
  return (
    <style>{`.salon-landing { --rail-accent: ${branding.primary}; }`}</style>
  );
}

export async function LandingBrandStatus() {
  const branding = await readSalonBranding();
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
