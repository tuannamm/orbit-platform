"use client";

export default function CalendarError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section aria-labelledby="calendar-error"><h1 id="calendar-error" className="text-2xl font-semibold">Không tải được lịch</h1><p className="mt-2 text-muted">Vui lòng kiểm tra kết nối rồi thử lại.</p><button type="button" className="button mt-4" onClick={reset}>Thử lại</button></section>;
}
