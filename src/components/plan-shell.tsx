"use client";

import { usePathname } from "next/navigation";
import { BottomNav, TopNav } from "@/components/nav";
import { OrphanedDrafts } from "@/components/orphaned-drafts";
import { QuickAdd } from "@/components/quick-add";
import { ReminderRefresh } from "@/components/reminder-settings";

export function PlanShell({ userId, today, children }: { userId: string; today: string; children: React.ReactNode }) {
  if (usePathname() === "/") return children;

  return (
    <div data-user-id={userId} className="app-shell flex min-h-dvh flex-col pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-8">
      <TopNav />
      <ReminderRefresh />
      <div className="app-content mx-auto w-full max-w-[1180px] flex-1 px-4 pt-4 lg:px-5 lg:pt-6">
        <QuickAdd today={today} />
        <main id="main-content" className="app-main mt-2 lg:mt-4" tabIndex={-1}>
          <OrphanedDrafts />
          {children}
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
