import { AppDataControls } from "./app-data-controls";
import { ClearDataButton } from "@/components/clear-data-button";
import { ExportButton } from "@/components/export-button";
import { ReminderSettings } from "@/components/reminder-settings";
import { NotificationTests } from "./notification-tests";
import { CategoryManager } from "@/components/category-manager";
import { getCategories } from "@/lib/categories";
import { DraftProvider } from "@/components/draft-store";
import { UndoProvider } from "@/components/undo-toast";
import { AccountSection } from "./account-section";
import { FileList } from "./file-list";
import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft, Database, HardDrive } from "lucide-react";
import { and, eq, isNull, sql } from "drizzle-orm";
import { LanguageSwitch } from "@/components/language-switch";
import { db } from "@/db";
import { habitSamples, journalEntries, notes, noteFiles, taskFiles } from "@/db/schema";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { isImageMime } from "@/lib/file-validation";
import { photoKey } from "@/lib/journal";
import { noteFileKey } from "@/lib/note-files";
import { requireUser } from "@/lib/session";
import { defaultStorage, objectKey } from "@/lib/storage";
import { storageUsage, storageWarning, type OwnedFile } from "@/lib/storage-usage";

export const maxDuration = 60;

async function readFiles(userId: string, photo: string) {
  const [objects, plan, notes, journal] = await Promise.all([
    defaultStorage.listAllKeys(),
    db.select({ task: taskFiles.taskId, id: taskFiles.id, name: taskFiles.name, mime: taskFiles.type }).from(taskFiles)
      .where(and(eq(taskFiles.userId, userId), eq(taskFiles.status, "ready"), isNull(taskFiles.deletedAt))),
    db.select({ id: noteFiles.id, name: noteFiles.name, mime: noteFiles.mime }).from(noteFiles).where(eq(noteFiles.userId, userId)),
    db.select({ day: journalEntries.day, photos: journalEntries.photos }).from(journalEntries)
      .where(and(eq(journalEntries.userId, userId), sql`jsonb_array_length(${journalEntries.photos}) > 0`)),
  ]);
  const owned = new Map<string, OwnedFile>();
  for (const f of plan) owned.set(objectKey(userId, f.task, f.id), {
    app: "Plan", id: f.id, name: f.name, preview: isImageMime(f.mime) ? `/api/files/${f.id}` : undefined,
  });
  for (const f of notes) owned.set(noteFileKey(f.id), {
    app: "Notes", id: f.id, name: f.name, preview: isImageMime(f.mime) ? `/api/notes/files/${f.id}` : undefined,
  });
  for (const row of journal) row.photos.forEach((id, i) =>
    owned.set(photoKey(id), {
      app: "Journal", id, day: row.day, name: `${photo} ${i + 1} · ${row.day}`,
      preview: `/api/journal?day=${row.day}&photo=${encodeURIComponent(id)}`,
    }));
  return storageUsage(objects, owned);
}

async function Storage({ userId }: { userId: string }) {
  const locale = await getLocale();
  const { preferences: m, AppSettingsPage } = await getMessages();
  const [files, usage] = await Promise.all([
    readFiles(userId, m.photo).catch(() => null),
    db.execute<{ bytes: string }>(sql`select sum(pg_database_size(datname)) as bytes from pg_database
      where has_database_privilege(datname, 'CONNECT')`).catch(() => null),
  ]);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  function size(bytes: number, base = 1000) {
    const units = base === 1000 ? ["B", "KB", "MB", "GB"] : ["B", "KiB", "MiB", "GiB"];
    let unit = 0;
    while (bytes >= base && unit < 3) { bytes /= base; unit++; }
    return number.format(bytes) + " " + units[unit];
  }
  function meter(label: string, used: number, capacity: number, base: number) {
    const warning = storageWarning(used, capacity);
    const percent = 100 * used / capacity;
    return <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
      <h3 className="flex items-center gap-2 font-semibold">
        {base === 1000 ? <HardDrive size={18} /> : <Database size={18} />}{label}
        {Number.isFinite(used) && <span className="ml-auto text-sm">{number.format(percent)}%</span>}
      </h3>
      {Number.isFinite(used) ? <>
        <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={capacity} aria-valuenow={Math.min(used, capacity)}
          className="h-2 overflow-hidden rounded-full bg-line">
          <div className={`h-full rounded-full ${warning === "critical" ? "bg-danger" : warning ? "bg-warn-ink" : "bg-accent"}`}
            style={{ width: Math.min(percent, 100) + "%", minWidth: used ? 2 : 0 }} />
        </div>
        <div className="flex flex-wrap justify-between gap-1 text-xs text-muted">
          <span>{m.used} {size(used, base)} / {size(capacity, base)}</span>
          <span>{m.free} {size(Math.max(0, capacity - used), base)}</span>
        </div>
        {warning && <p role="alert" className={warning === "critical" ? "text-sm text-danger" : "text-sm text-warn-ink"}>{m[warning]}</p>}
      </> : <p className="text-sm text-muted">{m.unavailable}</p>}
    </section>;
  }

  return <div className="space-y-3 tabular-nums">
    {meter(m.files, files?.total ?? NaN, 5_000_000_000, 1000)}
    {meter("PostgreSQL", Number(usage?.rows[0]?.bytes), 1024 ** 3, 1024)}
    <p className="text-xs text-muted">PostgreSQL · {AppSettingsPage.storageHint}</p>
    {files && <>
      <h3 className="pt-3 font-semibold">{m.breakdown}</h3>
      <dl className="divide-y divide-line rounded-2xl border border-line bg-surface px-4 text-sm">
        {Object.entries(files.apps).map(([app, bytes]) => <div key={app} className="flex justify-between py-3">
          <dt className="flex items-center gap-2"><span className={`size-2 rounded-full ${app === "Plan" ? "bg-accent" : app === "Notes" ? "bg-cat-orange" : "bg-cat-blue"}`} />{app}</dt>
          <dd>{size(bytes)}</dd>
        </div>)}
        {files.other > 0 && <div className="flex justify-between py-3 text-muted"><dt>{m.other}</dt><dd>{size(files.other)}</dd></div>}
      </dl>
      <FileList files={files.largest.map(file => ({ ...file, size: size(file.size) }))} />
    </>}
  </div>;
}

export default async function Preferences() {
  const user = await requireUser();
  const m = await getMessages();
  const { rows: [samples] } = await db.execute<Record<"Habits" | "Journal" | "Notes", boolean>>(sql`
    select exists(select 1 from ${habitSamples} where ${habitSamples.userId} = ${user.id}) as "Habits",
      exists(select 1 from ${journalEntries} where ${journalEntries.userId} = ${user.id} and ${journalEntries.sample}) as "Journal",
      exists(select 1 from ${notes} where ${notes.userId} = ${user.id} and ${notes.sample}) as "Notes"`);
  return <main className="mx-auto max-w-xl px-4 pt-[env(safe-area-inset-top)] pb-12">
    <header className="mb-5 flex min-h-16 items-center gap-2 border-b border-line">
      <Link href="/" aria-label={m.launcher.apps} className="-ml-3 grid size-11 place-items-center rounded-full hover:bg-surface"><ArrowLeft size={20} /></Link>
      <h1 className="text-xl font-semibold">{m.preferences.title}</h1>
    </header>
    <AccountSection email={user.email} />
    <LanguageSwitch />
    <UndoProvider key={user.id}>
      <div id="categories" className="mb-5 scroll-mt-4 border-t border-line pt-5">
        <DraftProvider>
          <CategoryManager categories={await getCategories(user.id)} />
        </DraftProvider>
      </div>
      <div id="reminders" className="mb-3 scroll-mt-4 border-t border-line pt-5">
        <ReminderSettings publicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
        <Suspense fallback={null}>
          <NotificationTests userId={user.id} />
        </Suspense>
      </div>
      <section id="data" className="mb-5 scroll-mt-4 space-y-3 border-t border-line pt-5">
        <h2 className="bloc-heading">{m.AppSettingsPage.data}</h2>
        <ExportButton />
        <div className="divide-y divide-line rounded-2xl border border-line bg-surface">
          <div className="flex flex-wrap items-center gap-x-3 px-3 py-1 text-sm">
            <span className="mr-auto font-medium">Orbit Plan</span>
            <ClearDataButton userId={user.id} />
          </div>
          <AppDataControls userId={user.id} samples={{ ...samples, Lingo: false }} />
        </div>
      </section>
    </UndoProvider>
    <h2 className="mb-3 border-t border-line pt-5 text-lg font-semibold">{m.preferences.storage}</h2>
    <Suspense fallback={<p role="status" className="text-muted">{m.launcher.loading}</p>}>
      <Storage userId={user.id} />
    </Suspense>
  </main>;
}
