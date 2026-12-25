"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { localDate } from "@/lib/tasks";

function hasTypedQuickAdd(): boolean {
  const quickInput = document.querySelector<HTMLInputElement>('form[data-quick-add="true"] input[name="title"]');
  return Boolean(quickInput && quickInput.value.trim().length > 0);
}

/**
 * Shared stale-state refresh across all (app) pages.
 * Open task/event editors persist in DraftStore and survive revalidation,
 * so we only pause refresh when a quick-add draft or open dialog is active.
 */
export function AppRefresh({ serverToday }: { serverToday: string }) {
  const router = useRouter();
  const refreshedDayRef = useRef(serverToday);

  useEffect(() => {
    refreshedDayRef.current = serverToday;
  }, [serverToday]);

  useEffect(() => {
    function maybeRefresh() {
      if (document.querySelector("dialog[open]") || hasTypedQuickAdd()) return;
      router.refresh();
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") maybeRefresh();
    };
    const onFocus = () => maybeRefresh();

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);

    const timer = setInterval(() => {
      const vnToday = localDate(new Date());
      if (vnToday !== refreshedDayRef.current && !document.querySelector("dialog[open]") && !hasTypedQuickAdd()) {
        refreshedDayRef.current = vnToday;
        router.refresh();
      }
    }, 15_000);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, [router]);

  return null;
}
