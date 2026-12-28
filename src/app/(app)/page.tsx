import Link from "next/link";
import { redirect } from "next/navigation";
import { getMessages } from "@/lib/i18n/server";

export const metadata = { title: "Orbit" };

export default async function OrbitHome({ searchParams }: PageProps<"/">) {
  // Keep existing reminders and bookmarked day views working.
  const params = await searchParams;
  const day = new URLSearchParams();
  for (const key of ["date", "tab", "quadrant"]) {
    const value = params[key];
    if (typeof value === "string") day.set(key, value);
  }
  if (day.size) redirect(`/plan?${day}`);

  const { launcher } = await getMessages();
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 pt-[calc(2rem+env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <h1 className="mb-8 flex items-center justify-center gap-2.5 text-3xl font-semibold tracking-tight">
        <svg aria-hidden="true" viewBox="0 0 40 40" className="size-10 text-accent" fill="currentColor">
          <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="3"/>
          <circle cx="20" cy="20" r="5"/>
          <circle cx="31" cy="9" r="5" stroke="var(--bg)" strokeWidth="2"/>
        </svg>
        Orbit
      </h1>
      <Link href="/plan" className="group relative isolate overflow-hidden rounded-3xl bg-[#10594f] p-5 text-white transition-colors hover:bg-[#106458] sm:p-7">
        <svg aria-hidden="true" viewBox="0 0 240 240" className="absolute top-1/2 -right-14 -z-10 w-[65%] -translate-y-1/2 text-[#86ecda] sm:right-[-2rem]" fill="none" stroke="currentColor">
          {[44, 74, 105].map(r => <circle key={r} cx="120" cy="120" r={r} opacity=".32"/>)}
          <circle cx="120" cy="120" r="16" fill="currentColor"/>
          <circle cx="120" cy="46" r="6" fill="currentColor"/>
          <circle cx="57" cy="204" r="4" fill="currentColor"/>
        </svg>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="mb-4 size-12 rounded-2xl bg-[#96efdc] p-2.5 text-[#103b35]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="16" rx="4"/><path d="M8 3v4m8-4v4M8 14l3 3 5-6"/>
        </svg>
        <h2 className="text-2xl font-semibold">Plan</h2>
        <p className="mt-1 max-w-[68%] text-sm text-pretty text-[#defaf4]">{launcher.plan}</p>
        <span className="mt-6 inline-flex min-h-11 items-center gap-3 rounded-full bg-white px-4 text-sm font-semibold text-[#103b35]">
          {launcher.open}
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10h14m-6-6 6 6-6 6"/></svg>
        </span>
      </Link>
      <section className="mt-7">
        <h2 className="mb-3 text-sm font-medium text-muted">{launcher.soon}</h2>
        <ul className="grid grid-cols-2 gap-3">
          {[
            { name: "Notes", color: "bg-[var(--cat-violet-soft)] text-[var(--cat-violet)]", path: "M6 3h12a2 2 0 0 1 2 2v10l-6 6H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm8 18v-6h6M8 8h8M8 12h4" },
            { name: "Money", color: "bg-[var(--cat-orange-soft)] text-[var(--cat-orange)]", path: "M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v12H5a2 2 0 0 1-2-2V6m17 6h-5v4h5" },
          ].map(app => (
            <li key={app.name} className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3 font-medium sm:gap-4 sm:p-5">
              <svg aria-hidden="true" viewBox="0 0 24 24" className={`size-9 rounded-xl p-2 ${app.color}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={app.path}/></svg>
              {app.name}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
