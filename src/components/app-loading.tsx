"use client";

import { useEffect } from "react";
import { useMessages } from "@/lib/i18n/provider";
import { OrbitBrand } from "./orbit-brand";

// Start downloading the active app's code while its server data is in flight.
const warm = {
  Plan: () => import("./day-view"),
  Habits: () => import("./habit-tracker"),
  Journal: () => import("@/app/journal/journal"),
  Notes: () => import("./notes-workspace"),
  Lingo: () => import("./lingo-workspace"),
};

export function AppLoading({ app }: { app: keyof typeof warm }) {
  const { launcher } = useMessages();
  useEffect(() => { void warm[app]().catch(() => {}); }, [app]);

  const indicator = (
    <div role="status" data-app-loading="" className="flex justify-center py-12">
      <span className="sr-only">{launcher.loading}</span>
      <span aria-hidden="true" className="size-6 rounded-full border-2 border-line border-t-accent motion-safe:animate-spin" />
    </div>
  );
  if (app === "Plan") return indicator;

  const notes = app === "Notes";
  return (
    <div className={notes ? "mx-auto max-w-screen-2xl px-3 sm:px-5 [--accent:var(--cat-orange)]"
      : app === "Lingo" ? "[--accent:var(--cat-pink)]" : app === "Habits" ? "[--accent:var(--cat-violet)]" : "[--accent:var(--cat-blue)]"}>
      <header className={`border-b border-line pt-[env(safe-area-inset-top)] ${notes ? "" : "bg-surface"}`}>
        <h1 className={`mx-auto flex items-center ${notes ? "min-h-16" : "min-h-14 max-w-xl px-4"}`}>
          <OrbitBrand app={app} label={launcher.apps} />
        </h1>
      </header>
      {indicator}
    </div>
  );
}
