import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { readSalonBranding } from "@/lib/salon-branding";

function Identity({
  name = "Salon POS",
  primary,
  secondary,
}: {
  name?: string;
  primary?: string;
  secondary?: string;
}) {
  return (
    <>
      <span
        className="mark"
        aria-hidden="true"
        style={{
          borderColor: primary,
          boxShadow: secondary ? `inset 0 0 0 2px ${secondary}` : undefined,
        }}
      >
        <Image src="/images/brand/mark.png" width={24} height={24} alt="" />
      </span>
      <span className="logo-name">{name}</span>
    </>
  );
}

async function ConfiguredIdentity() {
  const branding = await readSalonBranding();
  return branding.status === "ready" ? (
    <Identity
      name={branding.name}
      primary={branding.primary}
      secondary={branding.secondary}
    />
  ) : (
    <Identity />
  );
}

export function SalonWordmark({
  href,
  className,
}: {
  href: "/" | "#top" | "/workspace";
  className: string;
}) {
  return (
    <Link href={href} className={className}>
      <Suspense fallback={<Identity />}>
        <ConfiguredIdentity />
      </Suspense>
    </Link>
  );
}
