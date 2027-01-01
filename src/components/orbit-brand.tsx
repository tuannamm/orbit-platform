import Link, { type LinkProps } from "next/link";

export function OrbitBrand({ app, label, onNavigate, onHome }: {
  app: "Plan" | "Habits" | "Journal" | "Notes" | "Lingo";
  label: string;
  onNavigate?: LinkProps["onNavigate"];
  onHome?: LinkProps["onNavigate"];
}) {
  return (
    <span className="-ml-3 flex items-center">
      <Link href="/" onNavigate={onNavigate} aria-label={label} className="grid size-11 place-items-center rounded-lg text-accent hover:bg-surface-2">
        <svg aria-hidden="true" className="size-5" viewBox="0 0 20 20" fill="currentColor">
          {[1, 11].flatMap(x => [1, 11].map(y => <rect key={x + "-" + y} x={x} y={y} width="7" height="7" rx="2" />))}
        </svg>
      </Link>
      <Link href={`/${app.toLowerCase()}`} onNavigate={onHome}
        className="flex min-h-11 items-center rounded-lg text-lg font-semibold tracking-tight text-ink hover:text-accent">
        Orbit {app}
      </Link>
    </span>
  );
}
