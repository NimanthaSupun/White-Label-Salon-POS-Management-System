"use server";

import { redirect } from "next/navigation";
import {
  sessionApiRequest,
  clearSessionCookie,
  getStaffSession,
  readSessionRequest,
  saveSessionCookie,
} from "./session";

type SignInState = { error?: string; email?: string };

export async function signIn(
  _previous: SignInState,
  form: FormData,
): Promise<SignInState> {
  const email = form.get("email");
  const password = form.get("password");
  if (
    typeof email !== "string" ||
    !email.trim() ||
    email.length > 254 ||
    typeof password !== "string" ||
    !password ||
    Buffer.byteLength(password) > 1024
  ) {
    return { error: "Enter a valid email address and password." };
  }

  const request = await readSessionRequest();
  if (!request.origin)
    return {
      error: "Sign-in couldn’t start. Reload the page and try again.",
      email,
    };
  const response = await sessionApiRequest("auth/login", request, {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });

  if (response?.status === 401)
    return { error: "Email or password is incorrect.", email };
  if (response?.status === 400)
    return { error: "Enter a valid email address and password.", email };
  if (response?.status === 429)
    return {
      error: "Too many sign-in attempts. Wait a few minutes and try again.",
      email,
    };
  if (!response?.ok || !(await saveSessionCookie(response, request.origin))) {
    return {
      error: "Sign-in is temporarily unavailable. Please try again.",
      email,
    };
  }

  redirect("/workspace");
}

export async function signOut() {
  const request = await readSessionRequest();
  if (!request.origin) redirect("/workspace?signOut=unavailable");

  const session = await getStaffSession(request);
  if (session.status === "unavailable")
    redirect("/workspace?signOut=unavailable");
  if (session.status === "ready") {
    const response = await sessionApiRequest("auth/logout", request, {
      method: "POST",
      csrfToken: session.csrfToken,
    });
    if (response?.status !== 204 && response?.status !== 401) {
      redirect("/workspace?signOut=unavailable");
    }
  }

  await clearSessionCookie(request.origin);
  redirect("/login");
}
