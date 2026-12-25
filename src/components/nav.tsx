"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [{ href: "/", label: "Hôm nay" }, { href: "/inbox", label: "Inbox" }, { href: "/settings", label: "Cài đặt" }];

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Chính" className="fixed inset-x-0 bottom-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-2xl px-4">
        {links.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
            className="flex min-h-14 flex-1 items-center justify-center text-muted aria-[current=page]:font-semibold aria-[current=page]:text-accent">
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
