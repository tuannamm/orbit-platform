import { LanguageSwitch } from "@/components/language-switch";
import { getMessages } from "@/lib/i18n/server";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { getUser } from "@/lib/session";

export default async function LoginPage() {
  const m = await getMessages();
  if (await getUser()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-8">
      <div className="rounded-xl border border-line bg-surface p-6">
        <h1 className="mb-1 text-2xl font-semibold tracking-tight text-ink">Orbit</h1>
        <p className="mb-6 text-sm text-muted">{m.loginPage.intro}</p>
        <LanguageSwitch />
        <LoginForm />
      </div>
    </main>
  );
}
