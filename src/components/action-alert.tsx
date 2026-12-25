export type InlineError = {
  message: string;
  unauthenticated: boolean;
};

export function ActionAlert({ error, className = "" }: { error: InlineError; className?: string }) {
  return (
    <p
      role="alert"
      className={`rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger ${className}`}
    >
      {error.message}
      {error.unauthenticated && (
        <>
          {" "}
          <a href="/login" target="_blank" rel="noopener noreferrer" className="underline">
            Đăng nhập ở tab mới
          </a>
        </>
      )}
    </p>
  );
}
