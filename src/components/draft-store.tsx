"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { EventRow, Task } from "@/db/schema";
import { buildTaskProjectUpdateFields, buildTaskUpdateFields, taskSnapshotFromItem } from "@/lib/timeline";

export type TaskDraftFields = {
  projectId: string | null;
  stageId: string | null;
  important: boolean | null;
  urgent: boolean | null;
  categoryId: string | null;
  title: string;
  notes: string;
  plannedDate: string | null;
  dueDate: string | null;
  startTime: string;
  durationMinutes: string;
  travelMinutes: string;
  remindMinutes: string;
  repeatsWeekly: boolean;
};

export type EventDraftFields = {
  categoryId: string | null;
  title: string;
  location: string;
  date: string | null;
  startTime: string;
  durationMinutes: string;
  travelMinutes: string;
  remindMinutes: string;
  repeatsWeekly: boolean;
  repeatUntil: string | null;
};

export type StoredDraft =
  | {
      key: string;
      titleErrorVersion?: number;
      kind: "task";
      item: Task;
      fields: TaskDraftFields;
      today: string;
    }
  | {
      key: string;
      titleErrorVersion?: number;
      kind: "event";
      item: EventRow;
      fields: EventDraftFields;
      initialDate: string;
      today: string;
    };

type DraftContextValue = {
  hiddenDraftKeys: Set<string>;
  setDraftHidden: (key: string, hidden: boolean) => void;
  drafts: Record<string, StoredDraft>;
  openTask: (task: Task, today: string) => void;
  openEvent: (event: EventRow, initialDate: string, today: string) => void;
  updateTaskDraft: (id: string, patch: Partial<TaskDraftFields>) => void;
  updateEventDraft: (id: string, patch: Partial<EventDraftFields>) => void;
  closeDraft: (key: string) => void;
  markTitleError: (key: string) => void;
  clearAllDrafts: () => void;
  acquireFlight: (key: string) => boolean;
  releaseFlight: (key: string) => void;
  mountedKeys: Set<string>;
  registerMounted: (key: string) => () => void;
};

const DraftContext = createContext<DraftContextValue | null>(null);

export function taskDraftKey(id: string) {
  return `task:${id}`;
}

export function taskDraftUpdate(task: Task, fields: TaskDraftFields) {
  const entries = buildTaskUpdateFields(taskSnapshotFromItem(task), {
    ...fields,
    plannedDate: fields.plannedDate ?? "",
    dueDate: fields.dueDate ?? "",
    travelMinutes: fields.travelMinutes || "0",
  });
  entries.push(...buildTaskProjectUpdateFields(task, fields));
  if (fields.categoryId !== task.categoryId) entries.push(["categoryId", fields.categoryId ?? ""]);
  if (fields.important !== task.important) entries.push(["important", fields.important === null ? "" : String(fields.important)]);
  if (fields.urgent !== task.urgent) entries.push(["urgent", fields.urgent === null ? "" : String(fields.urgent)]);
  if (fields.repeatsWeekly !== Boolean(task.repeatsWeekly) || (fields.repeatsWeekly && !fields.plannedDate)) {
    entries.push(["repeatsWeekly", fields.repeatsWeekly ? "true" : "false"]);
  }
  if (!fields.durationMinutes && !entries.some(([entryKey]) => entryKey === "durationMinutes")) {
    entries.push(["durationMinutes", ""]);
  }
  if (task.videoSeconds) {
    const duration = entries.find(([field]) => field === "durationMinutes");
    if (duration) duration[0] = "videoDuration";
  }
  return entries;
}

export function eventDraftKey(id: string) {
  return `event:${id}`;
}

export function initialTaskFields(task: Task): TaskDraftFields {
  return {
    projectId: task.projectId,
    stageId: task.stageId,
    important: task.important,
    urgent: task.urgent,
    categoryId: task.categoryId,
    title: task.title,
    notes: task.notes,
    plannedDate: task.plannedDate,
    dueDate: task.dueDate,
    startTime: task.startTime ? task.startTime.slice(0, 5) : "",
    durationMinutes: taskSnapshotFromItem(task).durationMinutes,
    travelMinutes: String(task.travelMinutes ?? 0),
    remindMinutes: task.remindMinutes === null ? "" : String(task.remindMinutes),
    repeatsWeekly: Boolean(task.repeatsWeekly),
  };
}

export function initialEventFields(event: EventRow, initialDate: string): EventDraftFields {
  return {
    categoryId: event.categoryId,
    title: event.title,
    location: event.location,
    date: event.date || initialDate,
    startTime: event.startTime ? event.startTime.slice(0, 5) : "09:00",
    durationMinutes: String(event.durationMinutes ?? 60),
    travelMinutes: String(event.travelMinutes ?? 0),
    remindMinutes: event.remindMinutes === null ? "" : String(event.remindMinutes),
    repeatsWeekly: event.repeatsWeekly ?? false,
    repeatUntil: event.repeatUntil ?? null,
  };
}

export function useDraftStore() {
  const ctx = useContext(DraftContext);
  if (!ctx) {
    throw new Error("useDraftStore must be used inside DraftProvider");
  }
  return ctx;
}

export function DraftProvider({ children }: { children: React.ReactNode }) {
  const [hiddenDraftKeys, setHiddenDraftKeys] = useState<Set<string>>(new Set());
  const setDraftHidden = useCallback((key: string, hidden: boolean) => setHiddenDraftKeys(prev => {
    const next = new Set(prev);
    if (hidden) next.add(key); else next.delete(key);
    return next;
  }), []);
  const [drafts, setDrafts] = useState<Record<string, StoredDraft>>({});
  const [mountedCounts, setMountedCounts] = useState<Record<string, number>>({});
  const inFlightRef = useRef<Set<string>>(new Set());

  const openTask = useCallback((task: Task, today: string) => {
    const key = taskDraftKey(task.id);
    setDrafts((prev) => {
      if (prev[key]) return prev;
      return {
        ...prev,
        [key]: {
          key,
          kind: "task",
          item: task,
          fields: initialTaskFields(task),
          today,
        },
      };
    });
  }, []);

  const openEvent = useCallback((event: EventRow, initialDate: string, today: string) => {
    const key = eventDraftKey(event.id);
    setDrafts((prev) => {
      if (prev[key]) return prev;
      return {
        ...prev,
        [key]: {
          key,
          kind: "event",
          item: event,
          fields: initialEventFields(event, initialDate),
          initialDate,
          today,
        },
      };
    });
  }, []);

  const updateTaskDraft = useCallback((id: string, patch: Partial<TaskDraftFields>) => {
    const key = taskDraftKey(id);
    setDrafts((prev) => {
      const current = prev[key];
      if (!current || current.kind !== "task") return prev;
      return {
        ...prev,
        [key]: { ...current, fields: { ...current.fields, ...patch } },
      };
    });
  }, []);

  const updateEventDraft = useCallback((id: string, patch: Partial<EventDraftFields>) => {
    const key = eventDraftKey(id);
    setDrafts((prev) => {
      const current = prev[key];
      if (!current || current.kind !== "event") return prev;
      return {
        ...prev,
        [key]: { ...current, fields: { ...current.fields, ...patch } },
      };
    });
  }, []);

  const closeDraft = useCallback((key: string) => {
    setDrafts((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const markTitleError = useCallback((key: string) => {
    setDrafts(prev => prev[key] ? { ...prev, [key]: { ...prev[key], titleErrorVersion: (prev[key].titleErrorVersion ?? 0) + 1 } } : prev);
  }, []);

  const clearAllDrafts = useCallback(() => {
    setDrafts({});
  }, []);

  const acquireFlight = useCallback((key: string) => {
    if (inFlightRef.current.has(key)) return false;
    inFlightRef.current.add(key);
    return true;
  }, []);

  const releaseFlight = useCallback((key: string) => {
    inFlightRef.current.delete(key);
  }, []);

  const registerMounted = useCallback((key: string) => {
    setMountedCounts((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
    return () => {
      setMountedCounts((prev) => {
        const nextCount = (prev[key] ?? 1) - 1;
        if (nextCount <= 0) {
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return { ...prev, [key]: nextCount };
      });
    };
  }, []);

  const mountedKeys = useMemo(
    () => new Set(Object.keys(mountedCounts)),
    [mountedCounts],
  );

  const value = useMemo<DraftContextValue>(
    () => ({
      drafts,
      hiddenDraftKeys,
      setDraftHidden,
      openTask,
      openEvent,
      updateTaskDraft,
      updateEventDraft,
      closeDraft,
      markTitleError,
      clearAllDrafts,
      acquireFlight,
      releaseFlight,
      mountedKeys,
      registerMounted,
    }),
    [
      drafts,
      hiddenDraftKeys,
      setDraftHidden,
      openTask,
      openEvent,
      updateTaskDraft,
      updateEventDraft,
      closeDraft,
      markTitleError,
      clearAllDrafts,
      acquireFlight,
      releaseFlight,
      mountedKeys,
      registerMounted,
    ],
  );

  return <DraftContext.Provider value={value}>{children}</DraftContext.Provider>;
}
