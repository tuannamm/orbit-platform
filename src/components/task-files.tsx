"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelPendingTaskFile,
  completeTaskFileUpload,
  deleteTaskFile,
  listTaskFiles,
  prepareTaskFileUpload,
  restoreTaskFile,
  type TaskFileItem,
} from "@/app/file-actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { useUndo } from "@/components/undo-toast";
import {
  ImageDecodeError,
  documentMimeForFile,
  formatFileSize,
  isImageInputFile,
  prepareImageForUpload,
  type PreparedUploadFile,
} from "@/lib/image-resize";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import type { ErrorKey } from "@/lib/i18n/errors";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";

const TASK_FILES_LIMIT = 10;
const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const ACCEPT_ATTR = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".heic",
  ".heif",
  "application/pdf",
  ".pdf",
  DOCX_MIME,
  ".docx",
  XLSX_MIME,
  ".xlsx",
].join(",");

type UploadStatus = "preparing" | "uploading" | "verifying" | "error";

type UploadItem = {
  localId: string;
  sourceFile: File;
  prepared: PreparedUploadFile | null;
  fileId: string | null;
  name: string;
  progress: number;
  status: UploadStatus;
  error: ErrorKey | null;
  unauthenticated: boolean;
  canRetry: boolean;
};

function isImageType(type: string): boolean {
  return type === "image/jpeg" || type === "image/png" || type === "image/webp";
}

function docKindLabel(type: string): string {
  if (type === "application/pdf") return "PDF";
  if (type === DOCX_MIME) return "DOCX";
  if (type === XLSX_MIME) return "XLSX";
  return "FILE";
}

function docBadgeClass(type: string): string {
  if (type === "application/pdf") return "bg-cat-red-soft text-cat-red";
  if (type === DOCX_MIME) return "bg-cat-blue-soft text-cat-blue";
  if (type === XLSX_MIME) return "bg-cat-teal-soft text-cat-teal";
  return "bg-surface-2 text-muted";
}

function PaperclipIcon({ className = "size-3.5 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

export function TaskFilesMark({ count }: { count?: number }) {
  const m = useMessages();
  if (!count || count <= 0) return null;
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <PaperclipIcon />
      <span className="sr-only">{m.files.countLabel(count)}</span>
      <span aria-hidden="true">{count}</span>
    </span>
  );
}

function putFileWithProgress(
  url: string,
  headers: Record<string, string>,
  blob: Blob,
  onProgress: (percent: number) => void,
  onXhr: (xhr: XMLHttpRequest) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onXhr(xhr);
    xhr.open("PUT", url, true);
    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`PUT_${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error("NETWORK"));
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    xhr.send(blob);
  });
}

function ImageLightbox({
  images,
  index,
  undoMessage,
  onUndo,
  onDismissUndo,
  onChangeIndex,
  onDelete,
  onClose,
}: {
  images: TaskFileItem[];
  index: number;
  undoMessage: string | null;
  onUndo: () => void;
  onDismissUndo: () => void;
  onChangeIndex: (next: number) => void;
  onDelete: (file: TaskFileItem) => void;
  onClose: () => void;
}) {
  const m = useMessages();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [swipeDx, setSwipeDx] = useState(0);
  const [interacting, setInteracting] = useState(false);
  const [prevIndex, setPrevIndex] = useState(index);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ startDist: number; startScale: number } | null>(null);
  const dragRef = useRef<{
    id: number;
    x: number;
    y: number;
    at: number;
    startPanX: number;
    startPanY: number;
    mode: "swipe" | "pan";
  } | null>(null);
  const lastTapRef = useRef<{ at: number; x: number; y: number } | null>(null);

  if (prevIndex !== index) {
    setPrevIndex(index);
    setScale(1);
    setPan({ x: 0, y: 0 });
    setSwipeDx(0);
  }

  const current = images[index] ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const resetZoom = useCallback(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const stepZoom = useCallback((delta: number) => {
    setScale((currentScale) => {
      const next = Math.max(1, Math.min(4, Number((currentScale + delta).toFixed(2))));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const goPrev = useCallback(() => {
    if (images.length <= 1) return;
    onChangeIndex(index > 0 ? index - 1 : images.length - 1);
  }, [images.length, index, onChangeIndex]);

  const goNext = useCallback(() => {
    if (images.length <= 1) return;
    onChangeIndex(index < images.length - 1 ? index + 1 : 0);
  }, [images.length, index, onChangeIndex]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goPrev();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goNext();
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      stepZoom(0.5);
    } else if (event.key === "-") {
      event.preventDefault();
      stepZoom(-0.5);
    } else if (event.key === "0") {
      event.preventDefault();
      resetZoom();
    }
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    stageRef.current?.setPointerCapture(event.pointerId);
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { startDist: Math.max(dist, 1), startScale: scale };
      dragRef.current = null;
      setInteracting(true);
      setSwipeDx(0);
      return;
    }
    if (pointersRef.current.size === 1) {
      setInteracting(true);
      dragRef.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: performance.now(),
        startPanX: pan.x,
        startPanY: pan.y,
        mode: scale > 1 ? "pan" : "swipe",
      };
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const next = Math.max(1, Math.min(4, pinchRef.current.startScale * (dist / pinchRef.current.startDist)));
      setScale(next);
      if (next === 1) setPan({ x: 0, y: 0 });
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.mode === "pan") {
      setPan({ x: drag.startPanX + dx, y: drag.startPanY + dy });
    } else if (images.length > 1) {
      setSwipeDx(dx);
    }
  }

  function finishPointer(event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) setInteracting(false);
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const moved = Math.hypot(dx, dy);

    if (!cancelled && moved < 10) {
      const nowAt = event.timeStamp;
      const prev = lastTapRef.current;
      if (prev && nowAt - prev.at < 320 && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) < 30) {
        lastTapRef.current = null;
        if (scale > 1) resetZoom();
        else setScale(2);
      } else {
        lastTapRef.current = { at: nowAt, x: event.clientX, y: event.clientY };
      }
      setSwipeDx(0);
      return;
    }

    if (!cancelled && drag.mode === "swipe" && images.length > 1) {
      const elapsed = Math.max(1, performance.now() - drag.at);
      const velocity = Math.abs(dx) / elapsed;
      if (Math.abs(dx) >= 48 || (Math.abs(dx) > 28 && velocity > 0.35)) {
        if (dx < 0) goNext();
        else goPrev();
      }
    }
    setSwipeDx(0);
  }

  if (!current) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-label={m.files.viewImage}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={onKeyDown}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-black/95 p-0 text-white backdrop:bg-black/80"
    >
      <div className="flex h-full w-full flex-col">
        <div className="flex items-center justify-between gap-1 border-b border-white/15 px-2 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-xs font-semibold tabular-nums text-white/90">
              {m.files.imageCounter(index + 1, images.length)}
            </span>
            <span className="min-w-0 truncate text-xs text-white/75">{current.name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/15 disabled:opacity-40"
              aria-label={m.files.zoomOut}
              disabled={scale <= 1}
              onClick={() => stepZoom(-0.5)}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="M5 12h14" />
              </svg>
            </button>
            <button
              type="button"
              className="flex h-11 min-w-11 items-center justify-center rounded-lg px-1 text-xs font-semibold tabular-nums text-white hover:bg-white/15"
              aria-label={m.files.resetZoom}
              onClick={resetZoom}
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/15 disabled:opacity-40"
              aria-label={m.files.zoomIn}
              disabled={scale >= 4}
              onClick={() => stepZoom(0.5)}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-red-300 hover:bg-white/15"
              aria-label={m.files.deleteFile(current.name)}
              onClick={() => onDelete(current)}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15" />
              </svg>
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/15"
              aria-label={m.files.closeViewer}
              onClick={onClose}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          data-lightbox-stage=""
          className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => finishPointer(event, false)}
          onPointerCancel={(event) => finishPointer(event, true)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/files/${current.id}`}
            alt={current.name}
            draggable={false}
            className="max-h-full max-w-full object-contain transition-transform duration-100 motion-reduce:transition-none"
            style={{
              transform: `translate3d(${pan.x + swipeDx}px, ${pan.y}px, 0) scale(${scale})`,
              transitionDuration: interacting ? "0ms" : undefined,
            }}
          />

          {images.length > 1 && (
            <>
              <button
                type="button"
                className="absolute left-2 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
                aria-label={m.files.previousImage}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={goPrev}
              >
                <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                className="absolute right-2 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
                aria-label={m.files.nextImage}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={goNext}
              >
                <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            </>
          )}
        </div>

        {undoMessage && (
          <div className="flex items-center justify-between gap-2 border-t border-white/15 bg-black/90 px-3 py-2">
            <span className="text-sm text-white">{undoMessage}</span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                className="min-h-11 rounded-lg border border-white/40 px-3 text-sm font-semibold text-white hover:bg-white/15"
                onClick={onUndo}
              >
                {m.undoToast.undo}
              </button>
              <button
                type="button"
                className="flex size-11 items-center justify-center rounded-lg text-white/75 hover:bg-white/15"
                aria-label={m.undoToast.dismiss}
                onClick={onDismissUndo}
              >
                <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

export function TaskFilesEditor({
  taskId,
  initialCount = 0,
}: {
  taskId: string;
  initialCount?: number;
}) {
  const m = useMessages();
  const locale = useLocale();
  const { notify } = useUndo();
  const sectionRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const xhrsRef = useRef<Map<string, XMLHttpRequest>>(new Map());
  const cancelledIdsRef = useRef<Set<string>>(new Set());
  const dragDepthRef = useRef(0);
  const filesCountRef = useRef(initialCount);
  const activeUploadsRef = useRef(0);

  const [configured, setConfigured] = useState<boolean | null>(null);
  const [files, setFiles] = useState<TaskFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [reservationReleased, setReservationReleased] = useState(false);

  useEffect(() => {
    if (loading) return;
    // Keep the estimate until the fetched list finishes growing, then release it to natural height.
    const timer = window.setTimeout(() => setReservationReleased(true), 200);
    return () => clearTimeout(timer);
  }, [loading]);
  const [loadError, setLoadError] = useState<InlineError | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [sectionError, setSectionError] = useState<InlineError | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [lightboxUndo, setLightboxUndo] = useState<{ taskId: string; fileId: string; message: string } | null>(null);
  const lightboxUndoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const imageFiles = files.filter((file) => isImageType(file.type));
  const docFiles = files.filter((file) => !isImageType(file.type));
  const activeUploads = uploads.filter((item) => item.status !== "error");
  const hasActiveUploads = activeUploads.length > 0;
  const totalSlotsUsed = files.length + activeUploads.length;

  useEffect(() => {
    filesCountRef.current = files.length;
    activeUploadsRef.current = activeUploads.length;
  }, [files.length, activeUploads.length]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await callTaskAction(() => listTaskFiles(taskId), ACTION_ERROR.load);
      if (!alive) return;
      if (result.ok) {
        setConfigured(result.data.configured);
        setFiles(result.data.files);
        setLoadError(null);
      } else {
        setLoadError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [taskId]);

  useEffect(() => {
    return () => {
      if (lightboxUndoTimerRef.current) clearTimeout(lightboxUndoTimerRef.current);
    };
  }, []);

  const updateUpload = useCallback((localId: string, patch: Partial<UploadItem>) => {
    setUploads((prev) => prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item)));
  }, []);

  const runUpload = useCallback(
    async (localId: string, sourceFile: File, existingPrepared: PreparedUploadFile | null) => {
      cancelledIdsRef.current.delete(localId);
      let prepared = existingPrepared;
      let createdFileId: string | null = null;
      try {
        if (!prepared) {
          if (isImageInputFile(sourceFile)) {
            updateUpload(localId, { status: "preparing", error: null, progress: 0 });
            prepared = await prepareImageForUpload(sourceFile);
          } else {
            const docMime = documentMimeForFile(sourceFile);
            if (!docMime) {
              updateUpload(localId, {
                status: "error",
                error: "fileTypeUnsupported",
                unauthenticated: false,
                canRetry: false,
              });
              return;
            }
            if (sourceFile.size <= 0) {
              updateUpload(localId, {
                status: "error",
                error: "fileContentInvalid",
                unauthenticated: false,
                canRetry: false,
              });
              return;
            }
            if (sourceFile.size > DOCUMENT_MAX_BYTES) {
              updateUpload(localId, {
                status: "error",
                error: "fileTooLarge",
                unauthenticated: false,
                canRetry: false,
              });
              return;
            }
            prepared = {
              blob: sourceFile,
              name: sourceFile.name,
              type: docMime,
              width: null,
              height: null,
            };
          }
          if (cancelledIdsRef.current.has(localId)) return;
          updateUpload(localId, { prepared, name: prepared.name });
        }

        updateUpload(localId, { status: "preparing", error: null, progress: 0 });
        const prepResult = await callTaskAction(
          () =>
            prepareTaskFileUpload({
              taskId,
              name: prepared!.name,
              type: prepared!.type,
              size: prepared!.blob.size,
              width: prepared!.width,
              height: prepared!.height,
            }),
          "fileUploadFailed",
        );
        if (cancelledIdsRef.current.has(localId)) {
          if (prepResult.ok) {
            void callTaskAction(() => cancelPendingTaskFile(taskId, prepResult.data.fileId), ACTION_ERROR.delete);
          }
          return;
        }
        if (!prepResult.ok) {
          updateUpload(localId, {
            status: "error",
            error: prepResult.error,
            unauthenticated: prepResult.code === "unauthenticated",
            canRetry: prepResult.error !== "fileLimit" && prepResult.error !== "fileTypeUnsupported" && prepResult.error !== "fileTooLarge",
          });
          return;
        }

        createdFileId = prepResult.data.fileId;
        updateUpload(localId, { fileId: createdFileId, status: "uploading", progress: 0 });

        await putFileWithProgress(
          prepResult.data.uploadUrl,
          prepResult.data.headers,
          prepared.blob,
          (percent) => updateUpload(localId, { progress: percent }),
          (xhr) => {
            xhrsRef.current.set(localId, xhr);
          },
        );
        xhrsRef.current.delete(localId);

        if (cancelledIdsRef.current.has(localId)) {
          void callTaskAction(() => cancelPendingTaskFile(taskId, createdFileId!), ACTION_ERROR.delete);
          return;
        }

        updateUpload(localId, { status: "verifying", progress: 100 });
        const completeResult = await callTaskAction(
          () => completeTaskFileUpload(taskId, createdFileId!),
          "fileUploadFailed",
        );
        if (!completeResult.ok) {
          updateUpload(localId, {
            status: "error",
            fileId: null,
            error: completeResult.error,
            unauthenticated: completeResult.code === "unauthenticated",
            canRetry: completeResult.error !== "fileContentInvalid",
          });
          return;
        }

        setFiles((prev) => (prev.some((f) => f.id === completeResult.data.file.id) ? prev : [...prev, completeResult.data.file]));
        setUploads((prev) => prev.filter((item) => item.localId !== localId));
      } catch (error) {
        xhrsRef.current.delete(localId);
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (createdFileId) {
          void callTaskAction(() => cancelPendingTaskFile(taskId, createdFileId!), ACTION_ERROR.delete);
        }
        if (error instanceof ImageDecodeError) {
          updateUpload(localId, {
            status: "error",
            fileId: null,
            error: "fileDecodeFailed",
            unauthenticated: false,
            canRetry: false,
          });
          return;
        }
        updateUpload(localId, {
          status: "error",
          fileId: null,
          error: "fileUploadFailed",
          unauthenticated: false,
          canRetry: true,
        });
      }
    },
    [taskId, updateUpload],
  );

  const enqueueFiles = useCallback(
    (incoming: File[]) => {
      if (incoming.length === 0 || configured === false) return;
      setSectionError(null);
      const available = Math.max(0, TASK_FILES_LIMIT - (filesCountRef.current + activeUploadsRef.current));
      if (available <= 0) {
        setSectionError({ message: "fileLimit", unauthenticated: false });
        return;
      }
      const accepted = incoming.slice(0, available);
      if (incoming.length > available) {
        setSectionError({ message: "fileLimit", unauthenticated: false });
      }
      activeUploadsRef.current += accepted.length;
      const newItems: UploadItem[] = accepted.map((sourceFile) => ({
        localId: crypto.randomUUID(),
        sourceFile,
        prepared: null,
        fileId: null,
        name: sourceFile.name || "image",
        progress: 0,
        status: "preparing",
        error: null,
        unauthenticated: false,
        canRetry: true,
      }));
      setUploads((prev) => [...prev, ...newItems]);
      for (const item of newItems) {
        void runUpload(item.localId, item.sourceFile, null);
      }
    },
    [configured, runUpload],
  );

  useEffect(() => {
    const form = sectionRef.current?.closest("form");
    if (!form || configured !== true) return;
    function hasFiles(event: DragEvent) {
      return Array.from(event.dataTransfer?.types ?? []).includes("Files");
    }
    function onDragEnter(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDragOver(true);
    }
    function onDragOver(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    }
    function onDragLeave(event: DragEvent) {
      if (!hasFiles(event)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragOver(false);
    }
    function onDrop(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setDragOver(false);
      const dropped = Array.from(event.dataTransfer?.files ?? []);
      if (dropped.length > 0) enqueueFiles(dropped);
    }
    function onPaste(event: ClipboardEvent) {
      const items = Array.from(event.clipboardData?.items ?? []);
      const pastedImages = items
        .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
      if (pastedImages.length === 0) return;
      event.preventDefault();
      enqueueFiles(pastedImages);
    }
    form.addEventListener("dragenter", onDragEnter);
    form.addEventListener("dragover", onDragOver);
    form.addEventListener("dragleave", onDragLeave);
    form.addEventListener("drop", onDrop);
    form.addEventListener("paste", onPaste);
    return () => {
      form.removeEventListener("dragenter", onDragEnter);
      form.removeEventListener("dragover", onDragOver);
      form.removeEventListener("dragleave", onDragLeave);
      form.removeEventListener("drop", onDrop);
      form.removeEventListener("paste", onPaste);
    };
  }, [configured, enqueueFiles]);

  function handleCancelUpload(item: UploadItem) {
    cancelledIdsRef.current.add(item.localId);
    const xhr = xhrsRef.current.get(item.localId);
    if (xhr) {
      xhr.abort();
      xhrsRef.current.delete(item.localId);
    }
    setUploads((prev) => prev.filter((entry) => entry.localId !== item.localId));
    if (item.fileId) {
      void callTaskAction(() => cancelPendingTaskFile(taskId, item.fileId!), ACTION_ERROR.delete);
    }
  }

  function handleRetryUpload(item: UploadItem) {
    updateUpload(item.localId, { status: "preparing", error: null, progress: 0 });
    void runUpload(item.localId, item.sourceFile, item.prepared);
  }

  async function restoreDeletedFile(undo: { taskId: string; fileId: string }) {
    const restored = await callTaskAction(() => restoreTaskFile(undo), ACTION_ERROR.save);
    if (!restored.ok) {
      notify(restored.error, undefined, { unauthenticated: restored.code === "unauthenticated" });
      return;
    }
    setFiles((prev) => {
      if (prev.some((entry) => entry.id === restored.data.file.id)) return prev;
      return [...prev, restored.data.file].sort((a, b) => a.position - b.position);
    });
    notify(m.files.restored);
  }

  async function handleDeleteFile(file: TaskFileItem, fromLightbox = false) {
    const previous = files;
    const remainingImages = imageFiles.filter((entry) => entry.id !== file.id);
    setSectionError(null);
    setFiles((prev) => prev.filter((entry) => entry.id !== file.id));

    if (fromLightbox) {
      if (remainingImages.length === 0) {
        setViewerIndex(null);
      } else {
        setViewerIndex((idx) => (idx === null ? null : Math.min(idx, remainingImages.length - 1)));
      }
    }

    const result = await callTaskAction(() => deleteTaskFile(taskId, file.id), ACTION_ERROR.delete);
    if (!result.ok) {
      setFiles(previous);
      setSectionError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      return;
    }
    const undo = result.data.undo;
    if (!undo) return;

    if (fromLightbox && remainingImages.length > 0) {
      if (lightboxUndoTimerRef.current) clearTimeout(lightboxUndoTimerRef.current);
      setLightboxUndo({ ...undo, message: m.files.deleted });
      lightboxUndoTimerRef.current = setTimeout(() => setLightboxUndo(null), 8000);
    } else {
      notify(m.files.deleted, () => restoreDeletedFile(undo));
    }
  }

  const hasContent =
    files.length > 0 ||
    uploads.length > 0 ||
    (loading && initialCount > 0) ||
    dragOver ||
    Boolean(loadError) ||
    Boolean(sectionError) ||
    configured === false;

  return (
    <div
      ref={sectionRef}
      data-task-files={hasContent ? "filled" : "empty"}
      role="region"
      aria-label={m.files.title}
      style={{ minHeight: !reservationReleased && initialCount > 0 ? `${60 + Math.ceil(initialCount / 4) * 72}px` : "0px" }}
      className={`flex flex-col gap-1.5 transition-[min-height,background-color,border-color] duration-180 motion-reduce:transition-none ${
        dragOver
          ? "rounded-xl border border-dashed border-accent bg-accent/5 p-2"
          : hasContent
            ? "rounded-xl border border-line/70 bg-bg p-2"
            : ""
      }`}
    >
      <div className="flex min-h-11 items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-ink">{m.files.title}</span>
          {(files.length > 0 || activeUploads.length > 0) && (
            <span className="text-xs font-medium text-muted tabular-nums">
              {files.length}/{TASK_FILES_LIMIT}
            </span>
          )}
        </div>
        {configured === true && (
          <button
            type="button"
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-surface text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={m.files.add}
            disabled={totalSlotsUsed >= TASK_FILES_LIMIT}
            onClick={() => inputRef.current?.click()}
          >
            <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="sr-only"
        aria-label={m.files.add}
        onChange={(event) => {
          const picked = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (picked.length > 0) enqueueFiles(picked);
        }}
      />

      {hasContent && <div
        className="grid transition-[grid-template-rows] duration-180 ease-out motion-reduce:transition-none"
        style={{ gridTemplateRows: loading ? "0fr" : "1fr" }}
        inert={!reservationReleased && initialCount > 0}
      ><div className="min-h-0 overflow-hidden"><div className="flex flex-col gap-1.5">
      {dragOver && (
        <p className="text-xs font-semibold text-accent">{m.files.dropHint}</p>
      )}

      {loading && initialCount > 0 && (
        <p className="text-xs text-muted">{m.files.loading}</p>
      )}

      {configured === false && (
        <p className="text-xs text-muted">{m.files.notSetUp}</p>
      )}

      {loadError && <ActionAlert error={loadError} />}
      {sectionError && <ActionAlert error={sectionError} />}

      {imageFiles.length > 0 && (
        <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
          {imageFiles.map((file, idx) => (
            <div key={file.id} className="relative aspect-square w-full sm:size-[72px]">
              <button
                type="button"
                className="h-full w-full cursor-pointer overflow-hidden rounded-lg border border-line bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
                aria-label={m.files.openImage(file.name)}
                onClick={() => setViewerIndex(idx)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/files/${file.id}`}
                  alt={file.name}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </button>
              <button
                type="button"
                data-file-delete=""
                className="group absolute right-0 top-0 z-10 flex size-8 cursor-pointer items-start justify-end p-0.5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                aria-label={m.files.deleteFile(file.name)}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  void handleDeleteFile(file);
                }}
              >
                <span className="flex size-6 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/50 shadow-sm transition-colors group-hover:bg-danger">
                  <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </span>
              </button>
            </div>
          ))}
        </div>
      )}

      {docFiles.length > 0 && (
        <ul className="flex flex-col divide-y divide-line/70 overflow-hidden rounded-lg border border-line bg-surface">
          {docFiles.map((file) => {
            const isPdf = file.type === "application/pdf";
            return (
              <li key={file.id} className="flex min-h-11 items-center gap-2 pl-2">
                <a
                  href={`/api/files/${file.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1.5 text-sm text-ink hover:text-accent"
                  aria-label={isPdf ? m.files.openFile(file.name) : m.files.downloadFile(file.name)}
                >
                  <span
                    className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${docBadgeClass(file.type)}`}
                  >
                    {docKindLabel(file.type)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">
                    {formatFileSize(file.size, locale)}
                  </span>
                </a>
                <button
                  type="button"
                  className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger"
                  aria-label={m.files.deleteFile(file.name)}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleDeleteFile(file);
                  }}
                >
                  <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {uploads.length > 0 && (
        <ul
          className="flex flex-col gap-1.5"
          data-unsaved={hasActiveUploads ? "" : undefined}
        >
          {uploads.map((item) => (
            <li
              key={item.localId}
              className="flex flex-col gap-1 rounded-lg border border-line bg-surface px-2.5 py-2"
            >
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink">
                  {item.name}
                </span>
                <span className="shrink-0 text-xs text-muted tabular-nums">
                  {item.status === "preparing" && m.files.preparing}
                  {item.status === "uploading" && `${item.progress}%`}
                  {item.status === "verifying" && m.files.verifying}
                </span>
                {item.status === "error" ? (
                  <div className="flex shrink-0 items-center gap-1">
                    {item.canRetry && (
                      <button
                        type="button"
                        className="min-h-11 cursor-pointer rounded-lg border border-accent px-2.5 text-xs font-semibold text-accent hover:bg-surface-2"
                        onClick={() => handleRetryUpload(item)}
                      >
                        {m.files.retry}
                      </button>
                    )}
                    <button
                      type="button"
                      className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
                      aria-label={m.files.dismiss}
                      onClick={() => handleCancelUpload(item)}
                    >
                      <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="min-h-11 shrink-0 cursor-pointer rounded-lg px-2 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-ink"
                    onClick={() => handleCancelUpload(item)}
                  >
                    {m.files.cancel}
                  </button>
                )}
              </div>
              {item.status !== "error" && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full bg-accent transition-[width] duration-100 motion-reduce:transition-none"
                    style={{ width: `${item.status === "verifying" ? 100 : item.progress}%` }}
                  />
                </div>
              )}
              {item.status === "error" && item.error && (
                <p role="alert" className="text-xs text-danger">
                  {m.errors[item.error]}
                  {item.unauthenticated && (
                    <>
                      {" "}
                      <a href="/login" target="_blank" rel="noopener noreferrer" className="underline">
                        {m.actionAlert.signInNewTab}
                      </a>
                    </>
                  )}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      </div></div></div>}

      {viewerIndex !== null && imageFiles.length > 0 && (
        <ImageLightbox
          images={imageFiles}
          index={Math.min(viewerIndex, imageFiles.length - 1)}
          undoMessage={lightboxUndo?.message ?? null}
          onUndo={() => {
            if (!lightboxUndo) return;
            const saved = { taskId: lightboxUndo.taskId, fileId: lightboxUndo.fileId };
            if (lightboxUndoTimerRef.current) clearTimeout(lightboxUndoTimerRef.current);
            setLightboxUndo(null);
            void restoreDeletedFile(saved);
          }}
          onDismissUndo={() => {
            if (lightboxUndoTimerRef.current) clearTimeout(lightboxUndoTimerRef.current);
            setLightboxUndo(null);
          }}
          onChangeIndex={(next) => setViewerIndex(next)}
          onDelete={(file) => void handleDeleteFile(file, true)}
          onClose={() => {
            if (lightboxUndoTimerRef.current) clearTimeout(lightboxUndoTimerRef.current);
            setLightboxUndo(null);
            setViewerIndex(null);
          }}
        />
      )}
    </div>
  );
}
