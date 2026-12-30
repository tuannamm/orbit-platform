import Link from "next/link";
import { PageTabs } from "@/components/page-tabs";
import { formatTimestamp } from "@/lib/i18n/format";
import { getLocale } from "@/lib/i18n/server";
import { getMessages } from "@/lib/i18n/server";
import { CategoryManager } from "@/components/category-manager";
import { getCategories } from "@/lib/categories";
import { ExportButton } from "@/components/export-button";
import { ClearDataButton } from "@/components/clear-data-button";
import { ReminderSettings } from "@/components/reminder-settings";
import { AccountSection, Settings } from "@/components/settings";
import { latest, verdict, retryStatus, probeErrorText } from "@/lib/push";
import { requireUser } from "@/lib/session";

function delay(time: Date | null, planned: Date) {
  return time ? Math.ceil((+time - +planned) / 1000) + "s" : "—";
}

export default async function Page() {
  const m = await getMessages();
  const locale = await getLocale();
  const user = await requireUser();
  const rows = await latest(user.id);
  const count = rows.filter((r) => r.displayedAt).length;
  const result = verdict(rows, locale);
  const retry = retryStatus(rows);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <h1 className="text-2xl font-bold tracking-tight">{m.AppSettingsPage.title}</h1>
        <Link href="/preferences" className="text-sm font-medium text-accent">{m.preferences.title} ↗</Link>
      </header>

      <PageTabs label={m.AppSettingsPage.title} tabs={[
        {
          id: "reminders",
          label: m.reminderSettings.title,
          content: <>
            <ReminderSettings publicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
            <section className="space-y-2">
              <div className="bloc-heading-row">
                <h2 className="bloc-heading">{m.AppSettingsPage.testNotifications}</h2>
              </div>
              <p className="text-sm text-muted">
                {m.AppSettingsPage.testInstructions}</p>
              {retry.retryAt && (
                <p className="text-sm text-warn-ink">
                  {m.common.retryAt(formatTimestamp(new Date(retry.retryAt), locale))}</p>
              )}
              <Settings retryRun={retry.runId} publicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
            </section>

            {!!rows.length && (
              <section className="space-y-2">
                <div className="bloc-heading-row">
                  <h2 className="bloc-heading">{result}</h2>
                  <span className="bloc-count">{m.common.deviceReceipts(count)}</span>
                </div>
                <p className="text-sm text-muted">
                  {m.AppSettingsPage.resultsHint}</p>
                <div className="overflow-x-auto border-t border-line bg-surface">
                  <table className="w-full text-right text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-line text-muted">
                        <th className="px-3 py-2 text-left font-semibold">{m.AppSettingsPage.scheduled}</th>
                        <th className="px-2 py-2 font-semibold">{m.AppSettingsPage.received}</th>
                        <th className="px-2 py-2 font-semibold">{m.AppSettingsPage.sent}</th>
                        <th className="px-3 py-2 font-semibold">{m.AppSettingsPage.device}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className="border-b border-line">
                          <td className="px-3 py-3 text-left">
                            {formatTimestamp(r.scheduledAt, locale)}
                            {!r.displayedAt && r.error && <div className="text-danger">{probeErrorText(r.error, locale)}</div>}
                          </td>
                          <td className="px-2 py-3">{delay(r.receivedAt, r.scheduledAt)}</td>
                          <td className="px-2 py-3">{delay(r.pushedAt, r.scheduledAt)}</td>
                          <td className="px-3 py-3">{delay(r.displayedAt, r.scheduledAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>,
        },
        {
          id: "categories",
          label: m.categoryManager.title,
          content: <CategoryManager categories={await getCategories(user.id)} />,
        },
        {
          id: "data",
          label: m.AppSettingsPage.data,
          content: (
            <section className="space-y-2">
              <div className="bloc-heading-row">
                <h2 className="bloc-heading">{m.AppSettingsPage.yourData}</h2>
              </div>
              <ExportButton />
              <ClearDataButton userId={user.id} />
            </section>
          ),
        },
        {
          id: "account",
          label: m.settings.account,
          content: <>
            <AccountSection email={user.email} />
          </>,
        },
      ]} />
    </div>
  );
}
