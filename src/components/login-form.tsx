"use client";

import { useMessages } from "@/lib/i18n/provider";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function LoginForm() {
  const m = useMessages();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    const { error } = await authClient.signIn
      .email({ email: String(form.get("email")), password: String(form.get("password")) })
      .catch(() => ({ error: { status: 0 } }));
    // Render the root locale provider again for the signed-in account.
    if (!error) return window.location.replace(new URL("/", window.location.origin).href);
    setPending(false);
    if (error.status === 401) setError(m.loginForm.invalidCredentials);
    else if (error.status === 429) setError(m.loginForm.rateLimited);
    else setError(m.loginForm.signInFailed);
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Email
        <input className="field font-normal" name="email" type="email" autoComplete="username" required />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        {m.loginForm.password}<input className="field font-normal" name="password" type="password" autoComplete="current-password" required />
      </label>
      <p role="alert" className="text-sm text-danger empty:hidden">
        {error}
      </p>
      <button type="submit" className="button button-primary w-full" disabled={pending}>
        {pending ? m.loginForm.signingIn : m.loginForm.signIn}
      </button>
    </form>
  );
}
