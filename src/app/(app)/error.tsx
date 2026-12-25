"use client";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <p role="alert">Có lỗi xảy ra và thay đổi vừa rồi có thể chưa được lưu.</p>
      <button type="button" className="button button-primary" onClick={() => retry()}>
        Thử lại
      </button>
    </div>
  );
}
