import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/features/auth/auth-frame";
import { getStaffSession } from "@/features/auth/session";
import { SignInForm } from "@/features/auth/sign-in-form";

export const metadata: Metadata = { title: "Staff sign in | Salon POS" };
export const instant = false;

export default async function Login({ searchParams }: PageProps<"/login">) {
  const [session, params] = await Promise.all([
    getStaffSession(),
    searchParams,
  ]);
  if (session.status === "ready") redirect("/workspace");
  return (
    <AuthFrame>
      <p className="auth-eyebrow">Staff workspace</p>
      <h1>Sign in</h1>
      <p className="auth-description">
        Use your salon staff email and password.
      </p>
      <SignInForm
        expired={session.status === "expired" || params.reason === "expired"}
      />
    </AuthFrame>
  );
}
