"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useMessages } from "@/lib/i18n/provider";
import { isTitleDoubleTap, type TitleTap } from "@/lib/item-title";
import { TITLE_MAX } from "@/lib/tasks";

export function ItemTitle({
  open, value, savedValue, onChange, onOpen, label, metadata, badge,
  titleClassName = "font-medium", buttonRef, titleErrorVersion = 0,
}: {
  open: boolean;
  value: string;
  savedValue: string;
  onChange: (value: string) => void;
  onOpen?: () => void;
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
  const beforeRename = useRef(savedValue);
  const openedByTap = useRef(false);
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
    beforeRename.current = value;
    openedByTap.current = byTap;
    setRenaming(true);
    if (!open) onOpen?.();
  }

  function endRename(cancel: boolean) {
    if (cancel) onChange(beforeRename.current);
    setRenaming(false);
    setDismissedError(titleErrorVersion);
  }

  return <div className="min-w-0 flex-1">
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
      onPointerDown={() => { openedByTap.current = false; }}
      onBlur={() => { openedByTap.current = false; }}
      onSelect={event => {
        // Guard against the browser's delayed double-tap select-all right after opening from a tap.
        const el = event.currentTarget;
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
      aria-label={open ? m.itemTitle.rename(value) : undefined}
      className="min-h-11 w-full min-w-0 touch-manipulation cursor-pointer select-none py-1.5 text-left"
      onMouseDown={event => { if (event.detail >= 2) event.preventDefault(); }}
      onDoubleClick={event => event.preventDefault()}
      onClick={event => {
        if (open && event.detail === 0) { startRename(); return; }
        const onName = (event.target as Element).closest("[data-item-title-name]") !== null;
        const tap = { at: event.timeStamp, x: event.clientX, y: event.clientY };
        const doubleTap = onName && ((event.detail >= 2 && (event.nativeEvent as PointerEvent).pointerType !== "touch") || (event.detail > 0 && isTitleDoubleTap(previousTap.current, tap)));
        previousTap.current = onName && event.detail > 0 ? tap : null;
        if (doubleTap) {
          previousTap.current = null;
          startRename(true);
        } else if (!open) {
          setRenaming(value !== savedValue || !value.trim());
          onOpen?.();
        }
      }}
      onKeyDown={event => {
        if ((open && event.key === "Enter") || event.key === "F2") {
          event.preventDefault();
          startRename();
        }
      }}
    >
      <span data-item-title-name="" className={`block select-none wrap-anywhere text-base ${titleClassName}`}><span>{value}</span>{badge}</span>
      {!open && metadata}
    </button>}
    {open && metadata}
  </div>;
}
