import Link from "next/link";
import { redirect } from "next/navigation";
import { getDay } from "@/lib/day";
import { dayTabContents } from "@/lib/day-tabs";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";
import { formatCompactDate, formatScheduledDuration } from "@/lib/i18n/format";
import { getLocale, getMessages } from "@/lib/i18n/server";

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

  const now = new Date();
  const today = localDate(now);
  const user = await requireUser();
  const [data, locale, m] = await Promise.all([getDay(user.id, today, now), getLocale(), getMessages()]);
  const { doneOfDay, all } = dayTabContents(data);
  const progress = all ? doneOfDay / all : 0;
  const scheduled = formatScheduledDuration(data.totals.durationMinutes + data.totals.travelMinutes, locale);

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
      <Link href="/plan" className="flex items-center justify-between gap-2 rounded-3xl bg-[#10594f] p-4 min-[375px]:p-5 text-white transition-colors hover:bg-[#106458] sm:p-7">
        <div>
          <h2 className="text-lg font-semibold">{m.dayTabs.today}</h2>
          <time dateTime={today} className="text-sm text-[#b7e6dd]">{formatCompactDate(today, locale, today)}</time>
          <dl className="mt-5 flex flex-wrap gap-x-3 min-[375px]:gap-x-5 gap-y-2 sm:gap-x-9">
            {[[m.dayTabs.completed, `${doneOfDay}/${all}`], [m.dayTabs.scheduled, scheduled]].map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse gap-1">
                <dt className="text-xs text-[#c2eee5]">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums sm:text-xl">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div aria-hidden="true" className="relative grid size-16 min-[350px]:size-20 shrink-0 place-items-center min-[375px]:size-24 sm:size-28">
          <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" fill="none" strokeWidth="8">
            <circle cx="50" cy="50" r="44" stroke="#ffffff24"/>
            {progress > 0 && <circle cx="50" cy="50" r="44" pathLength="1" stroke="#96efdc" strokeLinecap="round" strokeDasharray={`${progress} 1`} />}
          </svg>
          <span className="text-lg font-semibold">{all ? Math.round(progress * 100) + "%" : "—"}</span>
        </div>
      </Link>
      <ul aria-label={m.launcher.apps} className="mt-8 grid grid-cols-3 gap-2">
        {[
          { name: "Plan", href: "/plan", color: "bg-[#96efdc] text-[#103b35]", path: "M7 5h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Zm1-2v4m8-4v4M8 14l3 3 5-6" },
          { name: "Habits", href: "/habits", color: "bg-[#d6bcff] text-[#3c235f]", path: "M21 12a9 9 0 1 1-9-9m4 1 2 2 4-4M8 12l3 3 5-5" },
          { name: "Journal", href: "/journal", color: "bg-[#b7d7ff] text-[#163c67]", path: "M5 18V5a2 2 0 0 1 2-2h12v18H7a2 2 0 0 1 0-4h12M9 3v14m3-9h4" },
          { name: "Notes", color: "bg-[var(--cat-blue-soft)] text-[var(--cat-blue)]", path: "M6 3h12a2 2 0 0 1 2 2v10l-6 6H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm8 18v-6h6M8 8h8M8 12h4" },
          { name: "Money", color: "bg-[var(--cat-orange-soft)] text-[var(--cat-orange)]", path: "M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v12H5a2 2 0 0 1-2-2V6m17 6h-5v4h5" },
        ].map(app => {
          const icon = <>
            <svg aria-hidden="true" viewBox="0 0 24 24" className={`mx-auto mb-2 size-16 rounded-[1.2rem] p-4 sm:size-18 ${app.color}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={app.path}/></svg>
            {app.name}
          </>;
          return <li key={app.name} className="text-center text-sm font-medium">
            {app.href ? <Link href={app.href} className="block rounded-xl hover:text-accent">{icon}</Link> :
              <>{icon}<span className="mt-1 block text-xs font-normal text-muted">{m.launcher.soon}</span></>}
          </li>;
        })}
      </ul>
    </main>
  );
}
