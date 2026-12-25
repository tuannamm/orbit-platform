"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { registerPush, removePush, testPush, begin } from "@/app/(app)/settings/actions";

export function Settings({ publicKey, retryRun }: { publicKey: string; retryRun?: string }) {
  const router = useRouter();

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const install = useSyncExternalStore(
    () => () => {},
    () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches,
    () => false,
  );
  async function run(action: "enable" | "test" | "start") {
    setBusy(true);
    setMessage("");
    try {
      const unsupported = "Thiết bị hoặc máy chủ chưa hỗ trợ thông báo.";
      if (!publicKey || !("Notification" in window) || !navigator.serviceWorker || !window.PushManager)
        return setMessage(unsupported);
      if (action === "enable" && (await Notification.requestPermission()) !== "granted")
        return setMessage("Hãy cho phép thông báo trong cài đặt thiết bị.");
      await navigator.serviceWorker.register("/sw.js");
      const { pushManager } = await navigator.serviceWorker.ready;
      if (!pushManager) return setMessage(unsupported);
      const sub =
        (await pushManager.getSubscription()) ??
        (action === "enable"
          ? await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
          : null);
      if (!sub) return setMessage("Hãy bật thông báo trên thiết bị này trước.");
      await registerPush(sub.toJSON());
      if (action === "enable") setMessage("Đã bật thông báo.");
      if (action === "test")
        setMessage(
          (await testPush(sub.endpoint))
            ? "Đã gửi thử. Hãy kiểm tra thông báo."
            : "Không gửi được. Hãy bật lại thông báo.",
        );
      if (action === "start")
        setMessage(
          (await begin(sub.endpoint, retryRun))
            ? "Đã tạo đợt thử. Kiểm tra lịch bên dưới."
            : "Đã có đợt thử đang chạy.",
        );
      router.refresh();
    } catch {
      setMessage("Không thực hiện được. Kiểm tra kết nối và quyền thông báo.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {install ? (
        <p>
          Trong Safari, nhấn Chia sẻ, chọn Thêm vào Màn hình chính, rồi mở Orbit từ biểu tượng mới để bật
          thông báo.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button className="button button-primary" disabled={busy} onClick={() => run("enable")}>
            Bật thông báo
          </button>
          <button className="button bg-surface" disabled={busy} onClick={() => run("test")}>
            Gửi thử
          </button>
          <button className="button bg-surface" disabled={busy} onClick={() => run("start")}>
            {retryRun ? "Thử lại 2 ngày (xóa đợt cũ)" : "Bắt đầu thử 2 ngày"}
          </button>
        </div>
      )}
      <p role="status">{busy ? "Đang xử lý…" : message}</p>
      <div className="flex justify-between">
        <button className="min-h-11 text-accent" onClick={() => router.refresh()}>
          Cập nhật kết quả
        </button>
        <button
          className="min-h-11 text-muted"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const registration = await navigator.serviceWorker?.getRegistration("/");
              const sub = await registration?.pushManager?.getSubscription();
              if (sub) {
                await removePush(sub.endpoint);
                await sub.unsubscribe();
              }
              const result = await authClient.signOut();
              if (result.error) throw Error();
              router.replace("/login");
              router.refresh();
            } catch {
              setMessage("Không thể đăng xuất. Hãy kiểm tra kết nối và thử lại.");
              setBusy(false);
            }
          }}
        >
          Đăng xuất
        </button>
      </div>
    </>
  );
}
