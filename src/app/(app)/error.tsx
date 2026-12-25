"use client";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="mx-auto max-w-md rounded-xl border border-line bg-surface p-6">
      <h1 className="mb-2 text-xl font-bold">Chưa tải được trang này</h1>
      <p role="alert" className="mb-4 text-sm text-muted">
        Có lỗi xảy ra và thay đổi vừa rồi có thể chưa được lưu. Hãy kiểm tra kết nối rồi thử lại.
      </p>
      <button type="button" className="button button-primary" onClick={() => retry()}>
        Thử lại
      </button>
    </div>
  );
}
