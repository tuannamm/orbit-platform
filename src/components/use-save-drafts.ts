"use client";

import { updateEvent, updateTask } from "@/app/actions";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";
import { taskPriority } from "@/lib/matrix";
import { buildEventUpdateFields, eventSnapshotFromItem } from "@/lib/timeline";
import { useMessages } from "@/lib/i18n/provider";
import type { InlineError } from "./action-alert";
import { notifyTaskUpdate } from "./task-item";
import { taskDraftUpdate, useDraftStore } from "./draft-store";
import { useUndo } from "./undo-toast";
import { flushChecklist } from "./checklist";

export function useSaveDrafts(today: string, setError: (error: InlineError | null) => void) {
  const { drafts, acquireFlight, releaseFlight, closeDraft, markTitleError } = useDraftStore();
  const { notify } = useUndo();
  const m = useMessages();
  return async (include: (draft: (typeof drafts)[string]) => boolean = () => true) => {
    const openDrafts = Object.values(drafts).filter(include);
    for (const draft of openDrafts) {
      const draftKey = draft.key;
      if (!acquireFlight(draftKey)) return false;
      try {
        if (draft.kind === "task" && !await flushChecklist(draft.item.id)) return false;
        const entries = draft.kind === "task" ? taskDraftUpdate(draft.item, draft.fields) : buildEventUpdateFields(eventSnapshotFromItem(draft.item, draft.initialDate), {
          ...draft.fields, date: draft.fields.date ?? "", repeatUntil: draft.fields.repeatUntil ?? "", repeatsWeekly: draft.fields.repeatsWeekly ? "true" : "",
        });
        if (draft.kind === "event" && draft.fields.categoryId !== draft.item.categoryId) entries.push(["categoryId", draft.fields.categoryId ?? ""]);
        if (entries.length > 0) {
          const form = new FormData();
          for (const [name, next] of entries) form.set(name, next);
          const result = await callTaskAction(() => draft.kind === "task" ? updateTask(draft.item.id, form) : updateEvent(draft.item.id, form), ACTION_ERROR.save);
          if (!result.ok) {
            if (["titleRequired", "titleLength", "titleInvalid", "eventTitleRequired", "eventTitleLength", "eventTitleInvalid"].includes(result.error)) markTitleError(draftKey);
            setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
            return false;
          }
          const target = draft.kind === "task" ? taskPriority(draft.fields, today).quadrant : null;
          const savedMessage = draft.kind === "task" && target && target !== taskPriority(draft.item, today).quadrant ? m.matrix.moved(m.matrix[target]) : m.taskItem.saved(draft.fields.title);
          if (draft.kind === "task") {
            notifyTaskUpdate(notify, m, savedMessage, result);
          } else {
            notify(savedMessage);
            if (result.reminderWarning) notify(m.actionAlert.reminderWarning);
          }
        }
        closeDraft(draftKey);
      } finally { releaseFlight(draftKey); }
    }
    return true;
  };
}
