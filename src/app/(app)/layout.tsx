import { Nav } from "@/components/nav";
import { QuickAdd } from "@/components/quick-add";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  await requireUser();
  return (
    <div className="mx-auto max-w-2xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-28">
      <QuickAdd />
      <main className="mt-6">{children}</main>
      <Nav />
    </div>
  );
}
