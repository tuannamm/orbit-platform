"use client";

import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

type Tab = { id: string; label: ReactNode; content?: ReactNode };

export function PageTabs({ label, tabs, children, local }: {
  label: string;
  tabs: Tab[];
  children?: ReactNode;
  local?: { id: string; select: (id: string) => void };
}) {
  const param = useSearchParams().get("tab");
  const active = tabs.find(tab => tab.id === (local?.id ?? param)) ?? tabs[0];

  return <>
    <div role="tablist" aria-label={label} className="flex rounded-xl border border-line bg-surface p-1">
      {tabs.map(({ id, label }, index) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={id + "-tab"}
          aria-selected={active.id === id}
          aria-controls={children ? "page-panel" : id + "-panel"}
          tabIndex={active.id === id ? 0 : -1}
          className="min-h-11 min-w-0 flex-1 cursor-pointer rounded-lg text-xs text-muted aria-selected:bg-surface-2 aria-selected:font-semibold aria-selected:text-accent min-[390px]:text-sm"
          onClick={() => {
            if (local) return local.select(id);
            const url = new URL(window.location.href);
            if (index === 0) url.searchParams.delete("tab");
            else url.searchParams.set("tab", id);
            window.history.replaceState(null, "", url);
          }}
          onKeyDown={event => {
            const n = tabs.length;
            const next = { ArrowLeft: (index + n - 1) % n, ArrowRight: (index + 1) % n, Home: 0, End: n - 1 };
            if (!Object.hasOwn(next, event.key)) return;
            event.preventDefault();
            const target = document.getElementById(tabs[next[event.key as keyof typeof next]].id + "-tab");
            target?.focus();
            target?.click();
          }}
        >
          {label}
        </button>
      ))}
    </div>
    {children ? (
      <div role="tabpanel" id="page-panel" aria-labelledby={active.id + "-tab"} className="space-y-3">{children}</div>
    ) : tabs.map(({ id, content }) => (
      <div key={id} role="tabpanel" id={id + "-panel"} aria-labelledby={id + "-tab"} hidden={active.id !== id} className="space-y-6">
        {content}
      </div>
    ))}
  </>;
}
