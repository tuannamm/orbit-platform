"use client";

import { useDraftStore } from "@/components/draft-store";
import { EventForm } from "@/components/event-form";
import { TaskEditorForm } from "@/components/task-item";

/**
 * Renders any open editor whose underlying row is no longer mounted on the
 * current page (e.g. moved to another day/section or rolled past midnight),
 * so unsaved drafts are never lost.
 */
export function OrphanedDrafts() {
  const { drafts, mountedKeys, closeDraft, hiddenDraftKeys } = useDraftStore();
  const orphans = Object.values(drafts).filter((d) => !mountedKeys.has(d.key) && !hiddenDraftKeys.has(d.key));

  if (orphans.length === 0) return null;

  return (
    <div className="mb-5 space-y-4">
      {orphans.map((draft) => (
        <section
          key={draft.key}
          className="rounded-xl border border-line bg-surface"
          aria-label={draft.kind === "task" ? "Bản nháp việc đang mở" : "Bản nháp lịch hẹn đang mở"}
        >
          <p className="px-4 pt-3 text-xs font-semibold text-muted">
            {draft.kind === "task"
              ? "Đang sửa việc (bản nháp được giữ lại)"
              : "Đang sửa lịch hẹn (bản nháp được giữ lại)"}
          </p>
          {draft.kind === "task" ? (
            <TaskEditorForm
              task={draft.item}
              today={draft.today}
              onSaved={() => closeDraft(draft.key)}
              onDeleted={() => closeDraft(draft.key)}
              onCancel={() => closeDraft(draft.key)}
            />
          ) : (
            <EventForm
              event={draft.item}
              initialDate={draft.initialDate}
              today={draft.today}
              onDone={() => closeDraft(draft.key)}
              onCancel={() => closeDraft(draft.key)}
            />
          )}
        </section>
      ))}
    </div>
  );
}
