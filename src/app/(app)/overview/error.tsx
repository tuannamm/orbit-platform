"use client";

export default function OverviewError({ retry }: { error: unknown; retry: () => void }) {
  return <div className="mx-auto max-w-md rounded-xl border border-line bg-surface p-5">
    <h1 className="text-xl font-semibold">Chưa tải được tổng quan</h1>
    <p role="alert" className="mt-2 text-sm text-muted">Không lấy được dữ liệu. Hãy kiểm tra kết nối rồi thử lại.</p>
    <button type="button" className="button button-primary mt-4" onClick={retry}>Thử lại</button>
  </div>;
}
