"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function LoginForm() {
  const router = useRouter();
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
    if (!error) return router.replace("/");
    setPending(false);
    if (error.status === 401) setError("Email hoặc mật khẩu không đúng.");
    else if (error.status === 429) setError("Bạn thử quá nhiều lần. Hãy đợi một chút rồi thử lại.");
    else setError("Không đăng nhập được. Kiểm tra kết nối rồi thử lại.");
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Email
        <input className="field font-normal" name="email" type="email" autoComplete="username" required />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Mật khẩu
        <input className="field font-normal" name="password" type="password" autoComplete="current-password" required />
      </label>
      <p role="alert" className="text-sm text-danger empty:hidden">
        {error}
      </p>
      <button type="submit" className="button button-primary w-full" disabled={pending}>
        {pending ? "Đang đăng nhập…" : "Đăng nhập"}
      </button>
    </form>
  );
}
