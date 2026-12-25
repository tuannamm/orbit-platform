import { Settings } from "@/components/settings";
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
  const rows = await latest((await requireUser()).id);
  const count = rows.filter((r) => r.displayedAt).length;
  const result = verdict(rows);
  const retry = retryStatus(rows);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Cài đặt</h1>
      <h2 className="font-semibold">Thử thông báo trên thiết bị này</h2>
      <p className="text-sm text-muted">
        Số liệu đạt khi máy chủ nhận đủ 20 xác nhận từ thiết bị, mỗi lần trễ không quá 2 phút. Hãy tự xác nhận
        thông báo thực sự xuất hiện, kể cả khi khóa máy.
      </p>
      {retry.retryAt && (
        <p className="text-sm text-muted">
          Từ {clock.format(retry.retryAt)} (giờ Việt Nam), hãy cập nhật kết quả để thử lại nếu lịch vẫn chưa được xác nhận.
        </p>
      )}
      <Settings retryRun={retry.runId} publicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
      {!!rows.length && (
        <>
          <h2 className="font-semibold">
            {result} · {count}/20 thiết bị đã nhận
          </h2>
          <p className="text-sm text-muted">
            Đợt gần nhất · Giờ Việt Nam. Độ trễ tính từ giờ hẹn đến khi máy chủ nhận lịch, gửi thành công và
            nhận xác nhận từ thiết bị. Dấu — là chưa rõ.
          </p>
          <table className="w-full text-right text-xs tabular-nums">
            <thead>
              <tr>
                <th className="text-left">Giờ hẹn</th>
                <th>Nhận</th>
                <th>Gửi</th>
                <th>Thiết bị</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="py-3 text-left">
                    {clock.format(r.scheduledAt)}
                    {!r.displayedAt && r.error && <div className="text-danger">{r.error}</div>}
                  </td>
                  <td>{delay(r.receivedAt, r.scheduledAt)}</td>
                  <td>{delay(r.pushedAt, r.scheduledAt)}</td>
                  <td>{delay(r.displayedAt, r.scheduledAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
