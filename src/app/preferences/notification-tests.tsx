import { Settings } from "@/components/settings";
import { formatTimestamp } from "@/lib/i18n/format";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { latest, verdict, retryStatus, probeErrorText } from "@/lib/push";

function delay(time: Date | null, planned: Date) {
  return time ? Math.ceil((+time - +planned) / 1000) + "s" : "—";
}

export async function NotificationTests({ userId }: { userId: string }) {
  const m = await getMessages();
  const locale = await getLocale();
  const rows = await latest(userId);
  const count = rows.filter(r => r.displayedAt).length;
  const result = verdict(rows, locale);
  const retry = retryStatus(rows);

  return <details className="space-y-2">
    <summary className="cursor-pointer py-3 text-sm font-medium text-muted">{m.AppSettingsPage.testNotifications}</summary>
    <p className="text-sm text-muted">
      {m.AppSettingsPage.testInstructions}</p>
    {retry.retryAt && (
      <p className="text-sm text-warn-ink">
        {m.common.retryAt(formatTimestamp(new Date(retry.retryAt), locale))}</p>
    )}
    <Settings retryRun={retry.runId} publicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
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
  </details>;
}
