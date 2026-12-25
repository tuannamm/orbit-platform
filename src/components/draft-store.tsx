"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { EventRow, Task } from "@/db/schema";

export type TaskDraftFields = {
  title: string;
  notes: string;
  plannedDate: string | null;
  dueDate: string | null;
  startTime: string;
  durationMinutes: string;
  travelMinutes: string;
  remindMinutes: string;
};

export type EventDraftFields = {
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
      kind: "task";
      item: Task;
      fields: TaskDraftFields;
      today: string;
    }
  | {
      key: string;
      kind: "event";
      item: EventRow;
      fields: EventDraftFields;
      initialDate: string;
      today: string;
    };

type DraftContextValue = {
  drafts: Record<string, StoredDraft>;
  openTask: (task: Task, today: string) => void;
  openEvent: (event: EventRow, initialDate: string, today: string) => void;
  updateTaskDraft: (id: string, patch: Partial<TaskDraftFields>) => void;
  updateEventDraft: (id: string, patch: Partial<EventDraftFields>) => void;
  closeDraft: (key: string) => void;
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

export function eventDraftKey(id: string) {
  return `event:${id}`;
}

export function initialTaskFields(task: Task): TaskDraftFields {
  return {
    title: task.title,
    notes: task.notes,
    plannedDate: task.plannedDate,
    dueDate: task.dueDate,
    startTime: task.startTime ? task.startTime.slice(0, 5) : "",
    durationMinutes: task.durationMinutes ? String(task.durationMinutes) : "",
    travelMinutes: String(task.travelMinutes ?? 0),
    remindMinutes: task.remindMinutes === null ? "" : String(task.remindMinutes),
  };
}

export function initialEventFields(event: EventRow, initialDate: string): EventDraftFields {
  return {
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
      openTask,
      openEvent,
      updateTaskDraft,
      updateEventDraft,
      closeDraft,
      clearAllDrafts,
      acquireFlight,
      releaseFlight,
      mountedKeys,
      registerMounted,
    }),
    [
      drafts,
      openTask,
      openEvent,
      updateTaskDraft,
      updateEventDraft,
      closeDraft,
      clearAllDrafts,
      acquireFlight,
      releaseFlight,
      mountedKeys,
      registerMounted,
    ],
  );

  return <DraftContext.Provider value={value}>{children}</DraftContext.Provider>;
}
