import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { readSalonBranding } from "@/lib/salon-branding";

async function ConfiguredName() {
  const branding = await readSalonBranding();
  return branding.status === "ready" ? branding.name : "Salon POS";
}

export function SalonWordmark({
  href,
  className,
}: {
  href: "/" | "#top";
  className: string;
}) {
  return (
    <Link href={href} className={className}>
      <span className="mark" aria-hidden="true">
        <Image src="/images/brand/mark.png" width={24} height={24} alt="" />
      </span>
      <span className="logo-name">
        <Suspense fallback="Salon POS">
          <ConfiguredName />
        </Suspense>
      </span>
    </Link>
  );
}
