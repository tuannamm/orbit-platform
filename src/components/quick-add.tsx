"use client";

import { useState, useTransition } from "react";
import { addTask } from "@/app/actions";
import { ACTION_ERROR, callTaskAction, TITLE_MAX } from "@/lib/tasks";

type Status =
  | { kind: "idle" }
  | { kind: "saved"; message: string }
  | { kind: "error"; message: string; unauthenticated: boolean };

export function QuickAdd() {
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const submitted = title;
    const form = new FormData(event.currentTarget);
    setStatus({ kind: "idle" });
    startTransition(async () => {
      const result = await callTaskAction(() => addTask(form), ACTION_ERROR.save);
      if (!result.ok) {
        setStatus({
          kind: "error",
          message: result.error,
          unauthenticated: result.code === "unauthenticated",
        });
        return;
      }
      startTransition(() => {
        setTitle((current) => (current === submitted ? "" : current));
        setStatus({ kind: "saved", message: "Đã lưu vào Inbox." });
      });
    });
  }

  return (
    <form noValidate onSubmit={handleSubmit}>
      <div className="flex gap-2">
        <input
          className="field"
          name="title"
          aria-label="Ghi nhanh việc mới"
          placeholder="Ghi nhanh việc mới"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={TITLE_MAX}
          autoComplete="off"
          aria-required="true"
        />
        <button type="submit" className="button button-primary" disabled={pending}>
          Lưu
        </button>
      </div>
      {status.kind === "error" ? (
        <p role="alert" className="mt-1 min-h-5 text-sm text-danger">
          {status.message}
          {status.unauthenticated && (
            <>
              {" "}
              <a href="/login" target="_blank" rel="noopener noreferrer" className="underline">
                Đăng nhập ở tab mới
              </a>
            </>
          )}
        </p>
      ) : (
        <p role="status" className="mt-1 min-h-5 text-sm text-muted">
          {pending ? "Đang lưu…" : status.kind === "saved" ? status.message : ""}
        </p>
      )}
    </form>
  );
}
