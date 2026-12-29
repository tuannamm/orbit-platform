import Link, { type LinkProps } from "next/link";

export function OrbitBrand({ app, label, onNavigate }: { app: "Plan" | "Habits" | "Journal" | "Notes"; label: string; onNavigate?: LinkProps["onNavigate"] }) {
  return (
    <Link href="/" onNavigate={onNavigate} aria-label={label} className="flex min-h-11 items-center gap-2 text-lg font-semibold tracking-tight text-ink">
      <svg aria-hidden="true" className="size-5 text-accent" viewBox="0 0 20 20" fill="currentColor">
        {[1, 11].flatMap(x => [1, 11].map(y => <rect key={x + "-" + y} x={x} y={y} width="7" height="7" rx="2" />))}
      </svg>
      Orbit {app}
    </Link>
  );
}
