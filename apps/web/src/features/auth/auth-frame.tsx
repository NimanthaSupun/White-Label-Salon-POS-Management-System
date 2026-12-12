import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { SalonWordmark } from "@/components/salon-wordmark";
import { salonPhotos } from "@/lib/salon-photos";
import "./auth.css";

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-shell">
        <div className="auth-side">
          <header className="auth-header">
            <SalonWordmark href="/" className="auth-wordmark" />
            <Link href="/" className="auth-home">
              Back to home
            </Link>
          </header>
          <div className="auth-content">{children}</div>
        </div>
        <div className="auth-photo" aria-hidden="true">
          <Image
            src={salonPhotos.heroMobile}
            alt=""
            fill
            sizes="(min-width: 900px) 46vw, 1px"
          />
        </div>
      </div>
    </main>
  );
}
