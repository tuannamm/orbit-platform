"use client";

import { useRouter } from "next/navigation";
import { useMessages } from "@/lib/i18n/provider";

export function InboxFilter({ selected, options }: {
  selected: string;
  options: { id: string; name: string; count: number }[];
}) {
  const router = useRouter();
  const m = useMessages();
  return (
    <label className="ml-auto flex min-h-11 w-fit max-w-full items-center gap-2 rounded-xl border border-line bg-surface pl-3 pr-2 text-sm text-ink focus-within:border-accent">
      <svg aria-hidden="true" className="size-4 shrink-0 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M3 5h18M6 12h12M10 19h4" />
      </svg>
      <select aria-label={m.AppInboxPage.filterCategory} value={selected}
        className="min-h-11 min-w-0 max-w-64 cursor-pointer truncate bg-surface pr-1 font-medium [field-sizing:content]"
        onChange={event => router.replace(event.target.value ? "/inbox?category=" + event.target.value : "/inbox", { scroll: false })}>
        {options.map(option => <option key={option.id} value={option.id}>{option.name} ({option.count})</option>)}
      </select>
    </label>
  );
}
