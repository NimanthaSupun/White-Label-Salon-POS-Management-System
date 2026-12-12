import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/features/auth/actions";
import { AuthFrame } from "@/features/auth/auth-frame";
import { getStaffSession } from "@/features/auth/session";

export const metadata: Metadata = { title: "Staff workspace | Salon POS" };
export const instant = false;

export default async function Workspace({
  searchParams,
}: PageProps<"/workspace">) {
  const [session, params] = await Promise.all([
    getStaffSession(),
    searchParams,
  ]);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") {
    return (
      <AuthFrame>
        <h1>Session unavailable</h1>
        <p className="auth-description">
          Your session couldn’t be verified. Please try again.
        </p>
        <form action="/workspace" method="get" className="auth-form">
          <button type="submit" className="auth-button">
            Try again
          </button>
        </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <p className="auth-eyebrow">Staff workspace</p>
      <h1>You’re signed in</h1>
      <p className="auth-description">
        Signed in as <strong>{session.email}</strong>.
      </p>
      <form action={signOut} className="auth-form">
        {params.signOut === "unavailable" && (
          <p className="auth-alert auth-error" role="alert">
            Couldn’t sign out. Please try again.
          </p>
        )}
        <button type="submit" className="auth-button">
          Sign out
        </button>
      </form>
    </AuthFrame>
  );
}
