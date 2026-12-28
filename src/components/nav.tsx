"use client";

import { useMessages } from "@/lib/i18n/provider";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { addTask } from "@/app/actions";
import { addUrgent, previewUrgent, undoUrgent } from "@/app/review-actions";
import { UrgentForm } from "@/components/urgent-form";

const links = [
  { href: "/overview", label: "overview" as const, icon: <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7" /></svg> },
  { href: "/calendar", label: "calendar" as const, icon: <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg> },
  {
    href: "/plan",
    label: "today" as const,
    icon: (
      <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="1" />
        <line x1="4" y1="9" x2="20" y2="9" />
      </svg>
    ),
  },
  {
    href: "/projects",
    label: "projects" as const,
    icon: (
      <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
      </svg>
    ),
  },
  {
    href: "/inbox",
    label: "inbox" as const,
    icon: (
      <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
        <polyline points="4 13 9 13 11 16 13 16 15 13 20 13" />
        <path d="M5 5h14l1 8v6H4v-6l1-8z" />
      </svg>
    ),
  },
  {
    href: "/review",
    label: "review" as const,
    icon: (
      <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    ),
  },

];

function isNavActive(path: string, href: string) {
  return href === "/projects" ? path === "/projects" || path.startsWith("/projects/") : path === href;
}

export function TopNav() {
  const m = useMessages();
  const path = usePathname();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [urgentOpened, setUrgentOpened] = useState(false);

  function openUrgent() {
    setUrgentOpened(true);
    dialogRef.current?.showModal();
    const input = dialogRef.current?.querySelector<HTMLInputElement>("input");
    if (input && !input.disabled) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function closeUrgent() {
    dialogRef.current?.close();
    requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }

  return (
    <header data-keep-editors="" className="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-14 max-w-[1180px] flex-wrap items-center justify-between gap-3 px-4">
        <Link href="/" aria-label={m.launcher.apps} className="flex min-h-11 items-center gap-2 text-lg font-semibold tracking-tight text-ink">
          <svg aria-hidden="true" className="size-5 text-accent" viewBox="0 0 20 20" fill="currentColor">
            {[1, 11].flatMap(x => [1, 11].map(y => <rect key={x + "-" + y} x={x} y={y} width="7" height="7" rx="2" />))}
          </svg>
          Orbit Plan
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          <nav aria-label={m.nav.mainNavigation} className="hidden items-center gap-1 lg:flex">
            {links.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={isNavActive(path, href) ? "page" : undefined}
                className="flex min-h-11 items-center rounded px-3 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-medium aria-[current=page]:text-ink"
              >
                {label === "inbox" ? "Inbox" : m.nav[label]}
              </Link>
            ))}
          </nav>
          <Link href="/settings" aria-label={m.nav.settings} className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-surface-2"><svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06-2 2-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21h-3v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06-2-2 .06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3v-3h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06 2-2 .06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3h3v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06 2 2-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21v3h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg></Link>
          <button
            ref={triggerRef}
            type="button"
            className="button px-3 text-sm"
            onClick={openUrgent}
          >
            {m.nav.urgent}
          </button>
        </div>
      </div>

      {/* Keep dialog mounted inside AppLayout so typed urgent text survives closing or navigating. */}
      <dialog
        ref={dialogRef}
        aria-label={m.nav.addUrgent}
        onClose={() => requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeUrgent();
        }}
        className="m-auto max-h-[90dvh] w-[min(calc(100vw-1.5rem),42rem)] overflow-y-auto rounded border border-line bg-bg p-0 text-ink backdrop:bg-black/45"
      >
        <div className="flex items-center justify-end border-b border-line bg-surface px-3 py-2">
          <button
            type="button"
            className="button button-quiet min-h-11 px-3 text-sm"
            onClick={closeUrgent}
          >
            {m.nav.close}
          </button>
        </div>
        <div className="p-4">
          {urgentOpened && (
            <UrgentForm
              actions={{ previewUrgent, addUrgent, undoUrgent, addTask }}
              onDone={closeUrgent}
            />
          )}
        </div>
      </dialog>
    </header>
  );
}

export function BottomNav() {
  const m = useMessages();
  const path = usePathname();
  return (
    <nav
      data-bottom-nav
      aria-label={m.nav.mobileNavigation}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-6 px-0.5 py-1">
        {links.map(({ href, label, icon }) => {
          const fullLabel = label === "inbox" ? "Inbox" : m.nav[label];
          const shortLabel = label === "overview" ? m.nav.overviewShort : label === "review" ? m.nav.reviewShort : fullLabel;
          return (
            <Link
              key={href}
              href={href}
              aria-current={isNavActive(path, href) ? "page" : undefined}
              aria-label={shortLabel !== fullLabel ? fullLabel : undefined}
              className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded px-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-medium aria-[current=page]:text-ink"
            >
              {icon}
              <span className="whitespace-nowrap text-center leading-tight tracking-[-0.02em] min-[360px]:tracking-normal">
                {shortLabel !== fullLabel ? (
                  <>
                    <span className="min-[360px]:hidden">{shortLabel}</span>
                    <span className="hidden min-[360px]:inline">{fullLabel}</span>
                  </>
                ) : (
                  fullLabel
                )}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
