"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useUndo } from "@/components/undo-toast";
import { useDraftStore } from "@/components/draft-store";
import { authClient } from "@/lib/auth-client";
import { registerPush, removePush, testPush, begin } from "@/app/(app)/settings/actions";

export function Settings({ publicKey, retryRun }: { publicKey: string; retryRun?: string }) {
  const router = useRouter();
  const { notify } = useUndo();

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const install = useSyncExternalStore(
    () => () => {},
    () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches,
    () => false,
  );
  async function run(action: "test" | "start") {
    setBusy(true);
    setMessage("");
    try {
      const unsupported = "Thiết bị hoặc máy chủ chưa hỗ trợ thông báo.";
      if (!publicKey || !("Notification" in window) || !navigator.serviceWorker || !window.PushManager)
        return setMessage(unsupported);
      await navigator.serviceWorker.register("/sw.js");
      const { pushManager } = await navigator.serviceWorker.ready;
      if (!pushManager) return setMessage(unsupported);
      const sub = await pushManager.getSubscription();
      if (!sub) return setMessage("Hãy bật thông báo trên thiết bị này trước.");
      await registerPush(sub.toJSON());
      if (action === "test") {
        if (await testPush(sub.endpoint)) notify("Đã gửi thử. Hãy kiểm tra thông báo.");
        else setMessage("Máy chủ chưa gửi được thông báo. Hãy thử lại sau hoặc bật lại thông báo.");
      }
      if (action === "start") {
        if (await begin(sub.endpoint, retryRun)) notify("Đã tạo đợt thử. Kiểm tra lịch bên dưới.");
        else setMessage("Đã có đợt thử đang chạy.");
      }
      router.refresh();
    } catch {
      setMessage("Máy chủ không xử lý được yêu cầu. Kiểm tra kết nối và quyền thông báo rồi thử lại.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        {install ? (
          <div className="border-b border-line p-4 text-sm">
            Trong Safari, nhấn Chia sẻ, chọn Thêm vào Màn hình chính, rồi mở Orbit từ biểu tượng mới để thử
            thông báo.
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 border-b border-line p-4">
            <button type="button" className="button" disabled={busy} onClick={() => run("test")}>
              Gửi thử
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => run("start")}>
              {retryRun ? "Thử lại 2 ngày (xóa đợt cũ)" : "Bắt đầu thử 2 ngày"}
            </button>
          </div>
        )}
        {(busy || message) && (
          <p role="status" className="border-b border-line px-4 py-3 text-sm text-muted">
            {busy ? "Đang xử lý…" : message}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <button type="button" className="button button-quiet" onClick={() => router.refresh()}>
            Cập nhật kết quả
          </button>
        </div>
      </div>
    </div>
  );
}

export function AccountSection({ email }: { email: string }) {
  const router = useRouter();
  const { clearAllDrafts } = useDraftStore();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  return (
    <section className="space-y-2" aria-labelledby="account-heading">
      <div className="bloc-heading-row">
        <h2 id="account-heading" className="bloc-heading">
          Tài khoản
        </h2>
      </div>
      <div className="rounded-xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="min-w-0 wrap-anywhere text-sm font-medium text-ink">{email}</p>
          <button
            type="button"
            className="button button-quiet shrink-0"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setMessage("");
              try {
                const registration = await navigator.serviceWorker?.getRegistration("/");
                const sub = await registration?.pushManager?.getSubscription();
                if (sub) {
                  await removePush(sub.endpoint);
                  await sub.unsubscribe();
                }
                const result = await authClient.signOut();
                if (result.error) throw Error();
                clearAllDrafts();
                router.replace("/login");
                router.refresh();
              } catch {
                setMessage("Không thể đăng xuất. Hãy kiểm tra kết nối và thử lại.");
                setBusy(false);
              }
            }}
          >
            {busy ? "Đang đăng xuất…" : "Đăng xuất"}
          </button>
        </div>
        {message && (
          <p role="alert" className="border-t border-danger bg-danger-bg px-4 py-3 text-sm text-danger">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
