"use client";

import { useUndo } from "@/components/undo-toast";
import { usePathname } from "next/navigation";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  checkDailySchedule,
  registerPush,
  reminderSettings,
  saveReminderSettings,
} from "@/app/(app)/settings/actions";
import { OPEN_PLAN_INTERVAL_MS } from "@/lib/reminder-plan";
import { REMINDER_WARNING_TEXT } from "@/components/action-alert";
import { raceWithTimeout, TIMEOUT_ERROR } from "@/components/review-contract";

const HEALTH_EVENT = "orbit:reminder-health";

type HealthDetail = {
  state: "ok" | "warning";
  seq: number;
};

let healthSeq = 0;

function emitHealth(state: "ok" | "warning") {
  healthSeq += 1;
  window.dispatchEvent(
    new CustomEvent<HealthDetail>(HEALTH_EVENT, {
      detail: { state, seq: healthSeq },
    }),
  );
}

function isCompleteTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

async function getActiveSubscription() {
  if (!("Notification" in window) || Notification.permission !== "granted") return null;
  const registration = await navigator.serviceWorker?.getRegistration("/");
  return registration?.pushManager?.getSubscription() ?? null;
}

type DeviceStatus =
  | "checking"
  | "ready"
  | "no-permission"
  | "no-subscription"
  | "unsupported"
  | "error";

async function detectDeviceStatus(): Promise<DeviceStatus> {
  if (!("Notification" in window) || !navigator.serviceWorker || !("PushManager" in window)) {
    return "unsupported";
  }
  if (Notification.permission !== "granted") return "no-permission";
  const sub = await getActiveSubscription();
  return sub ? "ready" : "no-subscription";
}

let health: Promise<boolean> | undefined;
let nextCheck = 0;

function checkScheduleHealth(force = false) {
  if (!health || force || Date.now() >= nextCheck) {
    nextCheck = Date.now() + OPEN_PLAN_INTERVAL_MS;
    health = refreshHealth().then((ok) => {
      emitHealth(ok ? "ok" : "warning");
      return ok;
    });
  }
  return health;
}

async function refreshHealth(): Promise<boolean> {
  try {
    const [healthy, result] = await Promise.all([
      checkDailySchedule(),
      getActiveSubscription().then((sub) => (sub ? registerPush(sub.toJSON()) : null)),
    ]);
    if (healthy && !result?.reminderWarning) return true;
    nextCheck = 0;
    return false;
  } catch {
    nextCheck = 0;
    return false;
  }
}

export function ReminderRefresh() {
  const { notify, dismiss } = useUndo();
  const pathname = usePathname();
  const warningRef = useRef<number | null>(null);

  useEffect(() => {
    if (pathname === "/settings" && warningRef.current !== null) {
      dismiss(warningRef.current);
      warningRef.current = null;
    }
    function onHealth(event: Event) {
      const detail = (event as CustomEvent<HealthDetail>).detail;
      if (!detail) return;
      if (warningRef.current !== null) dismiss(warningRef.current);
      warningRef.current = null;
      if (detail.state === "warning" && pathname !== "/settings") {
        warningRef.current = notify(
          "Không xác nhận được lịch nhắc. Kiểm tra kết nối rồi thử lại trong Cài đặt.",
          undefined,
          { warning: true },
        );
      }
    }
    function refresh() {
      if (!document.hidden) void checkScheduleHealth();
    }
    window.addEventListener(HEALTH_EVENT, onHealth);
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener(HEALTH_EVENT, onHealth);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [pathname, notify, dismiss]);

  return null;
}

export function ReminderSettings({ publicKey }: { publicKey: string }) {
  const { notify } = useUndo();
  const [saved, setSaved] = useState<{ enabled: boolean; reviewTime: string } | null>(null);
  const [draftTime, setDraftTime] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus>("checking");
  const [healthStatus, setHealthStatus] = useState<"checking" | "ok" | "warning">("checking");
  const [saving, setSaving] = useState(false);
  const [enablingDevice, setEnablingDevice] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    kind: "ok" | "warn" | "error";
    text: string;
  } | null>(null);

  const inFlightRef = useRef(false);

  const needsInstall = useSyncExternalStore(
    () => () => {},
    () =>
      /iPhone|iPad|iPod/.test(navigator.userAgent) &&
      !matchMedia("(display-mode: standalone)").matches,
    () => false,
  );

  const loadSettings = useCallback(async () => {
    setLoadError(false);
    try {
      const data = await reminderSettings();
      setSaved(data);
      setDraftTime(data.reviewTime);
    } catch {
      setLoadError(true);
    }
  }, []);

  const checkDevice = useCallback(async () => {
    try {
      const status = await detectDeviceStatus();
      setDeviceStatus(status);
    } catch {
      setDeviceStatus("error");
    }
  }, []);

  const recheckHealth = useCallback(async (force = false) => {
    setHealthStatus("checking");
    const ok = await checkScheduleHealth(force);
    setHealthStatus(ok ? "ok" : "warning");
  }, []);

  useEffect(() => {
    function onHealth(event: Event) {
      const detail = (event as CustomEvent<HealthDetail>).detail;
      if (!detail) return;
      setHealthStatus(detail.state);
    }
    window.addEventListener(HEALTH_EVENT, onHealth);
    queueMicrotask(() => {
      void loadSettings();
      void checkDevice();
      void recheckHealth();
    });
    const onCheck = () => {
      if (!document.hidden) void checkDevice();
    };
    window.addEventListener("focus", onCheck);
    document.addEventListener("visibilitychange", onCheck);
    return () => {
      window.removeEventListener(HEALTH_EVENT, onHealth);
      window.removeEventListener("focus", onCheck);
      document.removeEventListener("visibilitychange", onCheck);
    };
  }, [loadSettings, checkDevice, recheckHealth]);

  async function saveSwitch(nextEnabled: boolean) {
    if (!saved || inFlightRef.current) return;
    const prev = saved;
    inFlightRef.current = true;
    setSaving(true);
    setStatusMessage(null);
    setSaved({ ...prev, enabled: nextEnabled });

    try {
      const raced = await raceWithTimeout(
        saveReminderSettings(nextEnabled, prev.reviewTime),
      );
      if (raced.timedOut) {
        setSaved(prev);
        setStatusMessage({ kind: "error", text: TIMEOUT_ERROR });
        return;
      }
      const result = raced.value;
      if (result?.reminderWarning) setStatusMessage({ kind: "warn", text: REMINDER_WARNING_TEXT });
      else notify(nextEnabled ? "Đã bật nhắc nhở." : "Đã tắt nhắc nhở.");
    } catch {
      setSaved(prev);
      setStatusMessage({
        kind: "error",
        text: "Chưa lưu được. Đã giữ nguyên lựa chọn trước đó.",
      });
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  }

  async function saveTime(nextTime: string) {
    if (!saved || inFlightRef.current) return;
    if (!isCompleteTime(nextTime)) return;
    if (nextTime === saved.reviewTime) {
      setStatusMessage((cur) => (cur?.kind === "error" ? null : cur));
      return;
    }

    inFlightRef.current = true;
    setSaving(true);
    setStatusMessage(null);

    try {
      const raced = await raceWithTimeout(
        saveReminderSettings(saved.enabled, nextTime),
      );
      if (raced.timedOut) {
        setStatusMessage({ kind: "error", text: TIMEOUT_ERROR });
        return;
      }
      const result = raced.value;
      setSaved({ ...saved, reviewTime: nextTime });
      if (result?.reminderWarning) setStatusMessage({ kind: "warn", text: REMINDER_WARNING_TEXT });
      else notify(`Đã lưu giờ chốt ngày ${nextTime}.`);
    } catch {
      setStatusMessage({
        kind: "error",
        text: "Chưa lưu được giờ chốt ngày. Giá trị đang nhập vẫn được giữ để thử lại.",
      });
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  }

  async function enableOnThisDevice() {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setEnablingDevice(true);
    setStatusMessage(null);
    try {
      if (
        !publicKey ||
        !("Notification" in window) ||
        !navigator.serviceWorker ||
        !("PushManager" in window)
      ) {
        setDeviceStatus("unsupported");
        setStatusMessage({
          kind: "error",
          text: "Thiết bị hoặc máy chủ chưa hỗ trợ thông báo.",
        });
        return;
      }
      if ((await Notification.requestPermission()) !== "granted") {
        setDeviceStatus("no-permission");
        setStatusMessage({
          kind: "error",
          text: "Hãy cho phép thông báo trong cài đặt thiết bị.",
        });
        return;
      }
      await navigator.serviceWorker.register("/sw.js");
      const { pushManager } = await navigator.serviceWorker.ready;
      if (!pushManager) {
        setDeviceStatus("unsupported");
        setStatusMessage({
          kind: "error",
          text: "Thiết bị hoặc máy chủ chưa hỗ trợ thông báo.",
        });
        return;
      }
      const sub =
        (await pushManager.getSubscription()) ??
        (await pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: publicKey,
        }));
      const result = await registerPush(sub.toJSON());
      setDeviceStatus("ready");
      if (result?.reminderWarning) setStatusMessage({ kind: "warn", text: REMINDER_WARNING_TEXT });
      else notify("Đã bật thông báo trên thiết bị này.");
    } catch {
      setStatusMessage({
        kind: "error",
        text: "Máy chủ không xử lý được yêu cầu. Kiểm tra kết nối và quyền thông báo rồi thử lại.",
      });
    } finally {
      inFlightRef.current = false;
      setEnablingDevice(false);
    }
  }

  const busy = saving || enablingDevice;

  if (loadError && !saved) {
    return (
      <section className="space-y-2" aria-labelledby="reminder-heading">
        <div className="bloc-heading-row">
          <h2 id="reminder-heading" className="bloc-heading">
            Nhắc nhở
          </h2>
        </div>
        <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
          <p role="alert" className="text-sm text-danger">
            Không tải được cài đặt nhắc nhở.
          </p>
          <button type="button" className="button button-quiet" onClick={() => void loadSettings()}>
            Thử lại
          </button>
        </div>
      </section>
    );
  }

  if (!saved) {
    return (
      <section className="space-y-2" aria-labelledby="reminder-heading">
        <div className="bloc-heading-row">
          <h2 id="reminder-heading" className="bloc-heading">
            Nhắc nhở
          </h2>
        </div>
        <p role="status" className="border-t border-b border-line bg-surface p-4 text-sm text-muted">
          Đang tải cài đặt nhắc nhở…
        </p>
      </section>
    );
  }

  const deviceNotice =
    needsInstall
      ? {
          kind: "install" as const,
          text: "Trong Safari, nhấn Chia sẻ, chọn Thêm vào Màn hình chính, rồi mở Orbit từ biểu tượng mới để bật thông báo.",
        }
      : deviceStatus === "no-permission"
        ? {
            kind: "warn" as const,
            text: "Thiết bị này chưa cho phép thông báo.",
            canEnable: true,
          }
        : deviceStatus === "no-subscription"
          ? {
              kind: "warn" as const,
              text: "Thiết bị này chưa đăng ký nhận thông báo.",
              canEnable: true,
            }
          : deviceStatus === "unsupported"
            ? {
                kind: "warn" as const,
                text: "Thiết bị hoặc trình duyệt này chưa hỗ trợ thông báo đẩy.",
                canEnable: false,
              }
            : deviceStatus === "error"
              ? {
                  kind: "warn" as const,
                  text: "Không kiểm tra được đăng ký thông báo trên thiết bị này.",
                  canEnable: false,
                }
              : null;

  return (
    <section className="space-y-2" aria-labelledby="reminder-heading">
      <div className="bloc-heading-row">
        <h2 id="reminder-heading" className="bloc-heading">
          Nhắc nhở
        </h2>
        {saving && <span className="text-xs font-medium text-muted">Đang lưu…</span>}
      </div>

      <div className="rounded-xl border border-line bg-surface">
        <div className="divide-y divide-line">
          <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 px-4 py-3">
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">Nhắc nhở</span>
              <span className="block text-xs text-muted">
                {saved.enabled
                  ? "Gửi lời nhắc việc, lịch hẹn và chốt ngày trên mọi thiết bị đã bật."
                  : "Đang tắt. Giờ nhắc của từng mục vẫn được giữ."}
              </span>
            </span>
            <span className="relative inline-flex shrink-0 items-center">
              <input
                type="checkbox"
                role="switch"
                className="peer sr-only"
                checked={saved.enabled}
                aria-disabled={busy}
                onChange={(e) => {
                  if (busy) return;
                  void saveSwitch(e.target.checked);
                }}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none h-7 w-12 rounded-full border border-quiet bg-surface-2 transition-colors peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink peer-aria-disabled:opacity-60"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-1 size-5 rounded-full bg-ink transition-transform peer-checked:translate-x-5 peer-checked:bg-on-accent"
              />
            </span>
          </label>

          <label
            className={`flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-3 ${
              saved.enabled ? "" : "opacity-65"
            }`}
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">Nhắc chốt ngày</span>
              <span className="block text-xs text-muted">
                Giờ Việt Nam, hằng ngày. Tự lưu khi rời ô hoặc nhấn Enter.
              </span>
            </span>
            <input
              type="time"
              required
              aria-label="Nhắc chốt ngày"
              className="field w-32 font-normal"
              value={draftTime}
              onChange={(e) => {
                setStatusMessage((cur) => (cur?.kind === "error" ? null : cur));
                setDraftTime(e.target.value);
              }}
              onBlur={() => void saveTime(draftTime)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void saveTime(draftTime);
                }
              }}
            />
          </label>
        </div>

        {statusMessage && (
          <p
            role={statusMessage.kind === "error" ? "alert" : "status"}
            className={`border-t px-4 py-3 text-sm ${
              statusMessage.kind === "error"
                ? "border-danger bg-danger-bg text-danger"
                : statusMessage.kind === "warn"
                  ? "border-warn-line bg-warn-bg text-warn-ink"
                  : "border-line text-ok-ink"
            }`}
          >
            {statusMessage.text}
          </p>
        )}

        {deviceNotice && (
          <div className="border-t border-warn-line bg-warn-bg px-4 py-3 text-sm text-warn-ink">
            <p>{deviceNotice.text}</p>
            {deviceNotice.kind === "warn" && deviceNotice.canEnable && (
              <button
                type="button"
                className="button button-primary mt-2.5"
                disabled={busy}
                onClick={() => void enableOnThisDevice()}
              >
                {enablingDevice ? "Đang bật…" : "Bật thông báo trên thiết bị này"}
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm">
          {healthStatus === "checking" ? (
            <span className="text-muted">Đang kiểm tra lịch nhắc mỗi 6 giờ…</span>
          ) : healthStatus === "ok" ? (
            <span className="text-ok-ink">
              {deviceStatus === "ready" && !needsInstall
                ? "Lịch nhắc mỗi 6 giờ đang hoạt động. Thiết bị này đã sẵn sàng."
                : "Lịch nhắc mỗi 6 giờ đang hoạt động."}
            </span>
          ) : (
            <span className="text-warn-ink">
              Không xác nhận được lịch nhắc. Hãy kiểm tra kết nối mạng (hoặc cấu hình máy chủ QStash) rồi nhấn Thử lại.
            </span>
          )}
          <button
            type="button"
            className="button button-quiet px-3"
            disabled={healthStatus === "checking"}
            onClick={() => void recheckHealth(true)}
          >
            Thử lại
          </button>
        </div>
      </div>
    </section>
  );
}
