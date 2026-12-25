import { CategoryManager } from "@/components/category-manager";
import { getCategories } from "@/lib/categories";
import Link from "next/link";
import { ExportButton } from "@/components/export-button";
import { ReminderSettings } from "@/components/reminder-settings";
import { AccountSection, Settings } from "@/components/settings";
import { latest, verdict, retryStatus } from "@/lib/push";
import { requireUser } from "@/lib/session";

const clock = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
});

function delay(time: Date | null, planned: Date) {
  return time ? Math.ceil((+time - +planned) / 1000) + "s" : "—";
}

export default async function Page() {
  const user = await requireUser();
  const rows = await latest(user.id);
  const count = rows.filter((r) => r.displayedAt).length;
  const result = verdict(rows);
  const retry = retryStatus(rows);

  return (
    <div className="mx-auto -mt-4 max-w-2xl space-y-6">
      <header className="border-b border-line pb-3">
        <Link href="/" className="mb-2 inline-flex min-h-11 items-center text-sm font-semibold text-accent">← Về Hôm nay</Link>
        <h1 className="text-2xl font-bold tracking-tight">Cài đặt</h1>
      </header>

      <ReminderSettings publicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
      <CategoryManager categories={await getCategories(user.id)} />

      <section className="space-y-2">
        <div className="bloc-heading-row">
          <h2 className="bloc-heading">Dữ liệu của bạn</h2>
        </div>
        <ExportButton />
      </section>

      <section className="space-y-2">
        <div className="bloc-heading-row">
          <h2 className="bloc-heading">Thử thông báo (2 ngày)</h2>
        </div>
        <p className="text-sm text-muted">
          Thử thông báo trên thiết bị này. Đạt khi máy chủ nhận đủ 20 xác nhận từ thiết bị, mỗi lần trễ không quá 2 phút.
        </p>
        {retry.retryAt && (
          <p className="text-sm text-warn-ink">
            Từ {clock.format(retry.retryAt)} (giờ Việt Nam), hãy cập nhật kết quả để thử lại nếu lịch vẫn chưa được xác nhận.
          </p>
        )}
        <Settings retryRun={retry.runId} publicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
      </section>



      {!!rows.length && (
        <section className="space-y-2">
          <div className="bloc-heading-row">
            <h2 className="bloc-heading">{result}</h2>
            <span className="bloc-count">{count}/20 thiết bị đã nhận</span>
          </div>
          <p className="text-sm text-muted">
            Đợt gần nhất (giờ Việt Nam). Độ trễ tính từ giờ hẹn đến khi máy chủ nhận lịch, gửi thành công và
            nhận xác nhận từ thiết bị. Dấu — là chưa rõ.
          </p>
          <div className="overflow-x-auto border-t border-line bg-surface">
            <table className="w-full text-right text-xs tabular-nums">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="px-3 py-2 text-left font-semibold">Giờ hẹn</th>
                  <th className="px-2 py-2 font-semibold">Nhận</th>
                  <th className="px-2 py-2 font-semibold">Gửi</th>
                  <th className="px-3 py-2 font-semibold">Thiết bị</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line">
                    <td className="px-3 py-3 text-left">
                      {clock.format(r.scheduledAt)}
                      {!r.displayedAt && r.error && <div className="text-danger">{r.error}</div>}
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
      <AccountSection email={user.email} />
    </div>
  );
}
