"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useMessages } from "@/lib/i18n/provider";
import { isTitleDoubleTap, isTitleTap, TITLE_DOUBLE_TAP_MS, type TitleTap } from "@/lib/item-title";
import { TITLE_MAX } from "@/lib/tasks";

export function ItemTitle({
  open, value, savedValue, onChange, onOpen, label, metadata, badge, closeOnTap = false,
  titleClassName = "font-medium", buttonRef, titleErrorVersion = 0,
}: {
  open: boolean;
  value: string;
  savedValue: string;
  onChange: (value: string) => void;
  onOpen?: () => void;
  closeOnTap?: boolean;
  label: string;
  metadata?: ReactNode;
  badge?: ReactNode;
  titleClassName?: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  titleErrorVersion?: number;
}) {
  const m = useMessages();
  const localButton = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? localButton;
  const input = useRef<HTMLTextAreaElement>(null);
  const previousTap = useRef<TitleTap | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const down = useRef<TitleTap | null>(null);
  const validTap = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function cancelClose() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }

  function requestClose() {
    cancelClose();
    const row = root.current?.closest("li, [data-editor-boundary]");
    if (!row || row.closest("dialog") || row.querySelector("[data-unsaved]:not([data-checklist-add])")) return;
    row.querySelector<HTMLFormElement>("form[data-editor-open]")?.requestSubmit();
  }

  useEffect(() => {
    if (!open) cancelClose();
    return cancelClose;
  }, [open]);
  const beforeRename = useRef(savedValue);
  const openedByTap = useRef(false);
  const renameTapUntil = useRef(0);
  const inputDown = useRef<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState(() => open && (value !== savedValue || !value.trim()));
  const [dismissedError, setDismissedError] = useState(0);
  const showInput = open && (renaming || titleErrorVersion > dismissedError);

  useEffect(() => {
    if (!open) return;
    if (showInput) {
      window.getSelection()?.removeAllRanges();
      const el = input.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    } else {
      button.current?.focus({ preventScroll: true });
    }
  }, [open, showInput, button]);

  function startRename(byTap = false) {
    cancelClose();
    beforeRename.current = value;
    openedByTap.current = byTap;
    renameTapUntil.current = byTap ? performance.now() + TITLE_DOUBLE_TAP_MS : 0;
    setRenaming(true);
    if (!open) onOpen?.();
  }

  function endRename(cancel: boolean) {
    if (cancel) onChange(beforeRename.current);
    setRenaming(false);
    setDismissedError(titleErrorVersion);
  }

  return <div ref={root} className="min-w-0 flex-1"
    onPointerDown={event => {
      cancelClose();
      validTap.current = false;
      down.current = event.isPrimary && event.button === 0 && !(event.target instanceof HTMLTextAreaElement)
        ? { at: event.timeStamp, x: event.clientX, y: event.clientY } : null;
    }}
    onPointerMove={event => {
      if (down.current && Math.hypot(event.clientX - down.current.x, event.clientY - down.current.y) > 10) {
        down.current = null;
        previousTap.current = null;
        cancelClose();
      }
    }}
    onPointerUp={event => {
      validTap.current = isTitleTap(down.current, { at: event.timeStamp, x: event.clientX, y: event.clientY });
      down.current = null;
    }}
    onPointerCancel={() => { down.current = null; validTap.current = false; previousTap.current = null; cancelClose(); }}
    onContextMenu={() => { down.current = null; validTap.current = false; cancelClose(); }}
    onClick={event => {
      if (event.target instanceof HTMLTextAreaElement) return;
      if (event.detail > 0 && !validTap.current) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && root.current?.contains(selection.anchorNode)) {
        if (event.shiftKey || !validTap.current) return;
        selection.removeAllRanges();
      }
      if (open && event.detail === 0) { startRename(); return; }
      const tap = { at: event.timeStamp, x: event.clientX, y: event.clientY };
      const doubleTap = event.detail > 0 && isTitleDoubleTap(previousTap.current, tap);
      previousTap.current = event.detail > 0 ? tap : null;
      cancelClose();
      if (doubleTap) {
        previousTap.current = null;
        startRename(true);
      } else if (!open) {
        setRenaming(value !== savedValue || !value.trim());
        onOpen?.();
      } else if (closeOnTap && !root.current?.closest("dialog")) {
        closeTimer.current = setTimeout(requestClose, TITLE_DOUBLE_TAP_MS);
      }
    }}
    onKeyDown={event => {
      if (event.target !== button.current) return;
      if ((open && event.key === "Enter") || event.key === "F2") {
        event.preventDefault();
        previousTap.current = null;
        startRename();
      } else if (open && closeOnTap && event.key === " ") {
        event.preventDefault();
        previousTap.current = null;
        requestClose();
      }
    }}
  >
    {showInput ? <textarea
      ref={input}
      data-item-title-input=""
      aria-label={label}
      name="title"
      rows={1}
      maxLength={TITLE_MAX}
      value={value}
      onChange={event => {
        openedByTap.current = false;
        onChange(event.target.value);
      }}
      onPointerDown={event => { inputDown.current = { x: event.clientX, y: event.clientY }; }}
      onPointerMove={event => {
        if (inputDown.current && Math.hypot(event.clientX - inputDown.current.x, event.clientY - inputDown.current.y) > 10) renameTapUntil.current = 0;
      }}
      onClick={event => {
        if (!openedByTap.current && performance.now() > renameTapUntil.current) return;
        const el = event.currentTarget;
        if (el.selectionStart !== el.selectionEnd) el.setSelectionRange(el.selectionEnd, el.selectionEnd);
        openedByTap.current = false;
      }}
      onBlur={() => { openedByTap.current = false; }}
      onSelect={event => {
        // Guard against the browser's delayed double-tap select-all right after opening from a tap.
        const el = event.currentTarget;
        if (performance.now() <= renameTapUntil.current && el.selectionStart !== el.selectionEnd) {
          el.setSelectionRange(el.selectionEnd, el.selectionEnd);
          return;
        }
        if (!openedByTap.current || el.value.length === 0) return;
        if (el.selectionStart === 0 && el.selectionEnd === el.value.length) {
          openedByTap.current = false;
          el.setSelectionRange(el.value.length, el.value.length);
        }
      }}
      onKeyDown={event => {
        openedByTap.current = false;
        if (event.nativeEvent.isComposing || (event.key !== "Escape" && event.key !== "Enter")) return;
        event.preventDefault();
        event.stopPropagation();
        endRename(event.key === "Escape");
      }}
      className={`min-h-11 w-full min-w-0 touch-manipulation resize-none rounded border border-line bg-surface px-2 py-1.5 text-base text-ink [field-sizing:content] ${titleClassName}`}
    /> : <button
      ref={button}
      type="button"
      data-item-title=""
      aria-expanded={open}
      aria-label={open ? closeOnTap ? m.itemTitle.closeAndRename(value) : m.itemTitle.rename(value) : undefined}
      className="min-h-11 w-full min-w-0 touch-manipulation cursor-pointer select-none py-1.5 text-left"
      onMouseDown={event => { if (event.detail >= 2) event.preventDefault(); }}
      onDoubleClick={event => event.preventDefault()}

    >
      <span data-item-title-name="" className={`block select-none wrap-anywhere text-base leading-snug ${titleClassName}`}><span>{value}</span>{badge}</span>
      {metadata}
    </button>}
    {showInput && metadata}
  </div>;
}
