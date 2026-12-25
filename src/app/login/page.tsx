import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { getUser } from "@/lib/session";

export default async function LoginPage() {
  if (await getUser()) redirect("/");
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-8">
      <div className="border border-line border-t-2 border-t-rule border-b-2 border-b-rule bg-surface p-6">
        <h1 className="mb-1 text-3xl font-extrabold tracking-tight text-ink">Orbit</h1>
        <p className="mb-6 text-sm text-muted">Đăng nhập để xem lịch và việc trong ngày.</p>
        <LoginForm />
      </div>
    </main>
  );
}
