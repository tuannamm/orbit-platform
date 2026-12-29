import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lt, max, ne, or, sql } from "drizzle-orm";
import { accountWrite, db, type Tx } from "../db/index.ts";
import { noteFileKey, pruneNoteFiles } from "./note-files.ts";
import { photoKey } from "./journal.ts";
import { events, journalEntries, noteFiles, taskFiles, tasks, type TaskFile } from "../db/schema.ts";
import {
  DOCX_MIME,
  TASK_FILES_LIMIT,
  XLSX_MIME,
  buildContentDisposition,
  inspectImageHeader,
  inspectOoxmlZip,
  inspectPdfHeader,
  isAllowedMime,
  isImageMime,
  maxBytesForMime,
  validateDeclaredFile,
  type DeclaredFileInput,
} from "./file-validation.ts";
import {
  COURSE_PREVIEW_PREFIX, COURSE_PREVIEW_TTL,
  SIGNED_URL_EXPIRES_SECONDS,
  StorageError,
  defaultStorage,
  objectKey,
  type StorageClient,
} from "./storage.ts";
import {
  ACTION_ERROR,
  ValidationError,
  formatLogError,
  parseTaskId,
  runDataAction,
  type ActionResult,
} from "./tasks.ts";

export const FILE_PURGE_AFTER_MS = 24 * 60 * 60 * 1000;
export const ORPHAN_MIN_AGE_MS = 60 * 60 * 1000;
export const CLEAR_STORAGE_BUDGET_MS = 8_000;
// Marks expired tasks claimed for purge under the account lock so restores refuse them until files finish deleting.
export const PURGING_TASK_SENTINEL = new Date(0);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ClaimedFile = { id: string; userId: string; taskId: string };

export type TaskFileItem = {
  id: string;
  taskId: string;
  name: string;
  type: string;
  size: number;
  width: number | null;
  height: number | null;
  position: number;
  createdAt: string;
};

export type TaskFileUndo = {
  taskId: string;
  fileId: string;
};

function toFileItem(row: TaskFile): TaskFileItem {
  return {
    id: row.id,
    taskId: row.taskId,
    name: row.name,
    type: row.type,
    size: row.size,
    width: row.width,
    height: row.height,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
  };
}

function parseFileId(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new ValidationError("fileNotFound");
  }
  return value.toLowerCase();
}

function parseUndo(value: unknown): TaskFileUndo {
  if (!value || typeof value !== "object") throw new ValidationError("undoInvalid");
  const candidate = value as { taskId?: unknown; fileId?: unknown };
  return {
    taskId: parseTaskId(candidate.taskId).toLowerCase(),
    fileId: parseFileId(candidate.fileId),
  };
}

async function lockOwnActiveTask(tx: Tx, userId: string, taskId: string) {
  const [row] = await tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId), isNull(tasks.deletedAt)))
    .for("update");
  if (!row) throw new ValidationError("taskChanged");
  return row;
}

async function verifyUploadedContent(
  storage: StorageClient,
  key: string,
  row: TaskFile,
): Promise<{ ok: true; width: number | null; height: number | null } | { ok: false }> {
  if (!isAllowedMime(row.type)) return { ok: false };
  const head = await storage.headObject(key);
  if (!head || head.size !== row.size || head.size < 1 || head.size > maxBytesForMime(row.type)) {
    return { ok: false };
  }

  if (isImageMime(row.type)) {
    const initial = await storage.getObjectBytes(key, { start: 0, end: Math.min(head.size - 1, 65535) });
    if (!initial) return { ok: false };
    let dims = inspectImageHeader(row.type, initial);
    if (!dims && row.type === "image/jpeg" && head.size > initial.length) {
      const full = await storage.getObjectBytes(key);
      if (!full) return { ok: false };
      dims = inspectImageHeader(row.type, full);
    }
    if (!dims) return { ok: false };
    return { ok: true, width: dims.width, height: dims.height };
  }

  if (row.type === "application/pdf") {
    const headBytes = await storage.getObjectBytes(key, { start: 0, end: Math.min(head.size - 1, 63) });
    if (!headBytes || !inspectPdfHeader(headBytes)) return { ok: false };
    return { ok: true, width: null, height: null };
  }

  if (row.type === DOCX_MIME || row.type === XLSX_MIME) {
    const full = await storage.getObjectBytes(key);
    if (!full || full.length !== row.size || !inspectOoxmlZip(row.type, full)) return { ok: false };
    return { ok: true, width: null, height: null };
  }

  return { ok: false };
}

async function claimPendingDelete(
  userId: string,
  taskId: string,
  fileId: string,
): Promise<ClaimedFile | null> {
  return accountWrite(userId, async (tx) => {
    const [claimed] = await tx
      .update(taskFiles)
      .set({ status: "deleting" })
      .where(
        and(
          eq(taskFiles.id, fileId),
          eq(taskFiles.userId, userId),
          eq(taskFiles.taskId, taskId),
          eq(taskFiles.status, "pending"),
        ),
      )
      .returning({ id: taskFiles.id, userId: taskFiles.userId, taskId: taskFiles.taskId });
    return claimed ?? null;
  });
}

async function finishClaimedDelete(
  storage: StorageClient,
  row: ClaimedFile,
  logTag: string,
): Promise<boolean> {
  if (!storage.isConfigured()) return false;
  try {
    await storage.deleteObject(objectKey(row.userId, row.taskId, row.id));
  } catch (error) {
    console.error(formatLogError(logTag, error));
    return false;
  }
  await db
    .delete(taskFiles)
    .where(
      and(
        eq(taskFiles.id, row.id),
        eq(taskFiles.userId, row.userId),
        eq(taskFiles.status, "deleting"),
      ),
    );
  return true;
}

export function createFileActions(deps: {
  getUser: () => Promise<{ id: string } | null | undefined>;
  revalidate: () => void;
  now?: () => Date;
  storage?: StorageClient;
}) {
  const now = deps.now ?? (() => new Date());
  const storage = deps.storage ?? defaultStorage;

  function run<P, T>(
    action: string,
    parse: () => P,
    fallbackError: typeof ACTION_ERROR.load | typeof ACTION_ERROR.save | typeof ACTION_ERROR.delete | typeof ACTION_ERROR.update,
    execute: (userId: string, parsed: P) => Promise<T>,
  ): Promise<ActionResult<T>> {
    return runDataAction({
      parse,
      getUser: deps.getUser,
      fallbackError,
      onError: (error) => console.error(formatLogError(action, error)),
      run: ({ id: userId }, parsed) => execute(userId, parsed),
    });
  }

  return {
    listTaskFiles(taskId: string) {
      return run(
        "listTaskFiles",
        () => parseTaskId(taskId).toLowerCase(),
        ACTION_ERROR.load,
        async (userId, validTaskId): Promise<{ configured: boolean; files: TaskFileItem[] }> => {
          const [task] = await db
            .select({ id: tasks.id })
            .from(tasks)
            .where(and(eq(tasks.id, validTaskId), eq(tasks.userId, userId), isNull(tasks.deletedAt)));
          if (!task) throw new ValidationError("taskChanged");
          const rows = await db
            .select()
            .from(taskFiles)
            .where(
              and(
                eq(taskFiles.userId, userId),
                eq(taskFiles.taskId, validTaskId),
                eq(taskFiles.status, "ready"),
                isNull(taskFiles.deletedAt),
              ),
            )
            .orderBy(asc(taskFiles.position), asc(taskFiles.createdAt), asc(taskFiles.id));
          return {
            configured: storage.isConfigured(),
            files: rows.map(toFileItem),
          };
        },
      );
    },

    prepareUpload(input: DeclaredFileInput & { taskId: unknown }) {
      return run(
        "prepareUpload",
        () => ({
          taskId: parseTaskId(input?.taskId).toLowerCase(),
          file: validateDeclaredFile(input ?? {}),
        }),
        ACTION_ERROR.save,
        async (userId, parsed): Promise<{ fileId: string; uploadUrl: string; headers: Record<string, string> }> => {
          if (!storage.isConfigured()) {
            throw new ValidationError("filesNotConfigured");
          }
          const created = await accountWrite(userId, async (tx) => {
            await lockOwnActiveTask(tx, userId, parsed.taskId);
            const [activeCount] = await tx
              .select({ value: count() })
              .from(taskFiles)
              .where(
                and(
                  eq(taskFiles.userId, userId),
                  eq(taskFiles.taskId, parsed.taskId),
                  isNull(taskFiles.deletedAt),
                  ne(taskFiles.status, "deleting"),
                ),
              );
            if (activeCount.value >= TASK_FILES_LIMIT) {
              throw new ValidationError("fileLimit");
            }
            const [pos] = await tx
              .select({ value: max(taskFiles.position) })
              .from(taskFiles)
              .where(and(eq(taskFiles.userId, userId), eq(taskFiles.taskId, parsed.taskId)));
            const [row] = await tx
              .insert(taskFiles)
              .values({
                userId,
                taskId: parsed.taskId,
                name: parsed.file.name,
                type: parsed.file.type,
                size: parsed.file.size,
                width: parsed.file.width,
                height: parsed.file.height,
                status: "pending",
                position: (pos.value ?? -1) + 1,
                createdAt: now(),
              })
              .returning();
            return row;
          });

          try {
            const signed = await storage.signUpload({
              key: objectKey(userId, parsed.taskId, created.id),
              contentType: created.type,
              contentLength: created.size,
              expiresInSeconds: SIGNED_URL_EXPIRES_SECONDS,
            });
            return {
              fileId: created.id,
              uploadUrl: signed.url,
              headers: signed.headers,
            };
          } catch (error) {
            await db
              .delete(taskFiles)
              .where(
                and(
                  eq(taskFiles.id, created.id),
                  eq(taskFiles.userId, userId),
                  eq(taskFiles.status, "pending"),
                ),
              );
            throw error;
          }
        },
      );
    },

    completeUpload(taskId: string, fileId: string) {
      return run(
        "completeUpload",
        () => ({
          taskId: parseTaskId(taskId).toLowerCase(),
          fileId: parseFileId(fileId),
        }),
        ACTION_ERROR.save,
        async (userId, parsed): Promise<{ file: TaskFileItem }> => {
          if (!storage.isConfigured()) throw new ValidationError("filesNotConfigured");
          const [row] = await db
            .select({ file: taskFiles })
            .from(taskFiles)
            .innerJoin(tasks, and(eq(tasks.id, taskFiles.taskId), eq(tasks.userId, taskFiles.userId)))
            .where(
              and(
                eq(taskFiles.id, parsed.fileId),
                eq(taskFiles.userId, userId),
                eq(taskFiles.taskId, parsed.taskId),
                isNull(taskFiles.deletedAt),
                isNull(tasks.deletedAt),
              ),
            );
          if (!row || row.file.status === "deleting") throw new ValidationError("fileNotFound");
          if (row.file.status === "ready") return { file: toFileItem(row.file) };

          const key = objectKey(userId, parsed.taskId, parsed.fileId);
          const check = await verifyUploadedContent(storage, key, row.file);
          if (!check.ok) {
            const claimed = await claimPendingDelete(userId, parsed.taskId, parsed.fileId);
            if (!claimed) throw new ValidationError("fileNotFound");
            await finishClaimedDelete(storage, claimed, "files.rejectDelete");
            throw new ValidationError("fileContentInvalid");
          }

          const updated = await accountWrite(userId, async (tx) => {
            await lockOwnActiveTask(tx, userId, parsed.taskId);
            const [ready] = await tx
              .update(taskFiles)
              .set({ status: "ready", width: check.width, height: check.height })
              .where(
                and(
                  eq(taskFiles.id, parsed.fileId),
                  eq(taskFiles.userId, userId),
                  eq(taskFiles.taskId, parsed.taskId),
                  eq(taskFiles.status, "pending"),
                  isNull(taskFiles.deletedAt),
                ),
              )
              .returning();
            return ready;
          });
          if (!updated) throw new ValidationError("fileNotFound");
          deps.revalidate();
          return { file: toFileItem(updated) };
        },
      );
    },

    cancelPendingUpload(taskId: string, fileId: string) {
      return run(
        "cancelPendingUpload",
        () => ({
          taskId: parseTaskId(taskId).toLowerCase(),
          fileId: parseFileId(fileId),
        }),
        ACTION_ERROR.delete,
        async (userId, parsed) => {
          const claimed = await claimPendingDelete(userId, parsed.taskId, parsed.fileId);
          if (!claimed) return undefined;
          await finishClaimedDelete(storage, claimed, "files.cancelDelete");
          return undefined;
        },
      );
    },

    deleteFile(taskId: string, fileId: string) {
      return run(
        "deleteFile",
        () => ({
          taskId: parseTaskId(taskId).toLowerCase(),
          fileId: parseFileId(fileId),
        }),
        ACTION_ERROR.delete,
        async (userId, parsed): Promise<{ undo?: TaskFileUndo }> => {
          const deleted = await accountWrite(userId, async (tx) => {
            await lockOwnActiveTask(tx, userId, parsed.taskId);
            const [row] = await tx
              .update(taskFiles)
              .set({ deletedAt: now() })
              .where(
                and(
                  eq(taskFiles.id, parsed.fileId),
                  eq(taskFiles.userId, userId),
                  eq(taskFiles.taskId, parsed.taskId),
                  eq(taskFiles.status, "ready"),
                  isNull(taskFiles.deletedAt),
                ),
              )
              .returning({ id: taskFiles.id });
            if (row) return true;
            const [alreadyDeleted] = await tx
              .select({ id: taskFiles.id })
              .from(taskFiles)
              .where(
                and(
                  eq(taskFiles.id, parsed.fileId),
                  eq(taskFiles.userId, userId),
                  eq(taskFiles.taskId, parsed.taskId),
                  eq(taskFiles.status, "ready"),
                  isNotNull(taskFiles.deletedAt),
                ),
              );
            if (!alreadyDeleted) throw new ValidationError("fileNotFound");
            return false;
          });
          if (!deleted) return {};
          deps.revalidate();
          return { undo: { taskId: parsed.taskId, fileId: parsed.fileId } };
        },
      );
    },

    restoreFile(undo: TaskFileUndo) {
      return run(
        "restoreFile",
        () => parseUndo(undo),
        ACTION_ERROR.save,
        async (userId, parsed): Promise<{ file: TaskFileItem }> => {
          const restored = await accountWrite(userId, async (tx) => {
            await lockOwnActiveTask(tx, userId, parsed.taskId);
            const [existing] = await tx
              .select()
              .from(taskFiles)
              .where(
                and(
                  eq(taskFiles.id, parsed.fileId),
                  eq(taskFiles.userId, userId),
                  eq(taskFiles.taskId, parsed.taskId),
                  eq(taskFiles.status, "ready"),
                ),
              )
              .for("update");
            if (!existing) throw new ValidationError("fileNotFound");
            if (!existing.deletedAt) return existing;
            const [activeCount] = await tx
              .select({ value: count() })
              .from(taskFiles)
              .where(
                and(
                  eq(taskFiles.userId, userId),
                  eq(taskFiles.taskId, parsed.taskId),
                  isNull(taskFiles.deletedAt),
                  ne(taskFiles.status, "deleting"),
                ),
              );
            if (activeCount.value >= TASK_FILES_LIMIT) {
              throw new ValidationError("fileLimit");
            }
            const [updated] = await tx
              .update(taskFiles)
              .set({ deletedAt: null })
              .where(eq(taskFiles.id, existing.id))
              .returning();
            return updated;
          });
          deps.revalidate();
          return { file: toFileItem(restored) };
        },
      );
    },
  };
}

export async function fileReadResponse(
  request: Request,
  rawFileId: string,
  deps: {
    getUser: () => Promise<{ id: string } | null | undefined>;
    storage?: StorageClient;
  },
): Promise<Response> {
  const baseHeaders = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  const storage = deps.storage ?? defaultStorage;
  try {
    if (!UUID_RE.test(rawFileId)) {
      return new Response("Not found", { status: 404, headers: baseHeaders });
    }
    const fileId = rawFileId.toLowerCase();
    const user = await deps.getUser();
    if (!user) {
      return new Response("Unauthorized", { status: 401, headers: baseHeaders });
    }
    if (!storage.isConfigured()) {
      return new Response("Storage not configured", { status: 503, headers: baseHeaders });
    }
    const [row] = await db
      .select({ file: taskFiles })
      .from(taskFiles)
      .innerJoin(tasks, and(eq(tasks.id, taskFiles.taskId), eq(tasks.userId, taskFiles.userId)))
      .where(
        and(
          eq(taskFiles.id, fileId),
          eq(taskFiles.userId, user.id),
          eq(taskFiles.status, "ready"),
          isNull(taskFiles.deletedAt),
          isNull(tasks.deletedAt),
        ),
      );
    if (!row) {
      return new Response("Not found", { status: 404, headers: baseHeaders });
    }
    const url = new URL(request.url);
    const forceDownload = url.searchParams.get("download") === "1";
    const isOffice = row.file.type === DOCX_MIME || row.file.type === XLSX_MIME;
    const disposition = forceDownload || isOffice ? "attachment" : "inline";
    const signedUrl = await storage.signDownload({
      key: objectKey(row.file.userId, row.file.taskId, row.file.id),
      contentType: row.file.type,
      contentDisposition: buildContentDisposition(row.file.name, disposition),
      expiresInSeconds: SIGNED_URL_EXPIRES_SECONDS,
    });
    return new Response(null, {
      status: 302,
      headers: { ...baseHeaders, Location: signedUrl },
    });
  } catch (error) {
    console.error(formatLogError("files.read", error));
    return new Response("File error", { status: 500, headers: baseHeaders });
  }
}

async function usersWithExpiredWork(cutoff: Date): Promise<string[]> {
  const [fileUsers, taskUsers, eventUsers] = await Promise.all([
    db
      .selectDistinct({ userId: taskFiles.userId })
      .from(taskFiles)
      .where(
        or(
          eq(taskFiles.status, "deleting"),
          lt(taskFiles.deletedAt, cutoff),
          and(eq(taskFiles.status, "pending"), lt(taskFiles.createdAt, cutoff)),
        ),
      ),
    db
      .selectDistinct({ userId: tasks.userId })
      .from(tasks)
      .where(
        and(
          isNotNull(tasks.deletedAt),
          or(lt(tasks.deletedAt, cutoff), eq(tasks.deletedAt, PURGING_TASK_SENTINEL)),
        ),
      ),
    db
      .selectDistinct({ userId: events.userId })
      .from(events)
      .where(and(isNotNull(events.deletedAt), lt(events.deletedAt, cutoff))),
  ]);
  return [...new Set([...fileUsers, ...taskUsers, ...eventUsers].map((row) => row.userId))].sort();
}

async function claimPurgeForUser(userId: string, cutoff: Date): Promise<ClaimedFile[]> {
  return accountWrite(userId, async (tx) => {
    const existingDeleting = await tx
      .select({ id: taskFiles.id, userId: taskFiles.userId, taskId: taskFiles.taskId })
      .from(taskFiles)
      .where(and(eq(taskFiles.userId, userId), eq(taskFiles.status, "deleting")));

    const expiredTasks = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          isNotNull(tasks.deletedAt),
          or(lt(tasks.deletedAt, cutoff), eq(tasks.deletedAt, PURGING_TASK_SENTINEL)),
        ),
      )
      .for("update");

    let taskClaimedFiles: ClaimedFile[] = [];
    if (expiredTasks.length > 0) {
      const expiredTaskIds = expiredTasks.map((row) => row.id);
      taskClaimedFiles = await tx
        .update(taskFiles)
        .set({ status: "deleting" })
        .where(
          and(
            eq(taskFiles.userId, userId),
            inArray(taskFiles.taskId, expiredTaskIds),
            ne(taskFiles.status, "deleting"),
          ),
        )
        .returning({ id: taskFiles.id, userId: taskFiles.userId, taskId: taskFiles.taskId });

      // Mark expired tasks with remaining file rows in the same lock so concurrent restores fail atomically.
      await tx
        .update(tasks)
        .set({ deletedAt: PURGING_TASK_SENTINEL })
        .where(
          and(
            eq(tasks.userId, userId),
            inArray(tasks.id, expiredTaskIds),
            gt(tasks.deletedAt, PURGING_TASK_SENTINEL),
            sql`exists (select 1 from task_files f where f.task_id = ${tasks.id})`,
          ),
        );

      await tx
        .delete(tasks)
        .where(
          and(
            eq(tasks.userId, userId),
            inArray(tasks.id, expiredTaskIds),
            sql`not exists (select 1 from task_files f where f.task_id = ${tasks.id})`,
          ),
        );
    }

    const individualClaimed = await tx
      .update(taskFiles)
      .set({ status: "deleting" })
      .where(
        and(
          eq(taskFiles.userId, userId),
          ne(taskFiles.status, "deleting"),
          or(
            lt(taskFiles.deletedAt, cutoff),
            and(eq(taskFiles.status, "pending"), lt(taskFiles.createdAt, cutoff)),
          ),
        ),
      )
      .returning({ id: taskFiles.id, userId: taskFiles.userId, taskId: taskFiles.taskId });

    await tx
      .delete(events)
      .where(
        and(
          eq(events.userId, userId),
          isNotNull(events.deletedAt),
          lt(events.deletedAt, cutoff),
        ),
      );

    const byId = new Map<string, ClaimedFile>();
    for (const row of [...existingDeleting, ...taskClaimedFiles, ...individualClaimed]) {
      byId.set(row.id, row);
    }
    return [...byId.values()];
  });
}

export async function purgeExpiredFilesAndTasks(options: {
  userId?: string;
  now: Date;
  storage?: StorageClient;
  stopAtMs?: number;
}): Promise<{ ok: boolean }> {
  const storage = options.storage ?? defaultStorage;
  const cutoff = new Date(options.now.getTime() - FILE_PURGE_AFTER_MS);
  const stopAt = options.stopAtMs ?? Number.POSITIVE_INFINITY;
  let ok = true;

  const userIds = options.userId ? [options.userId] : await usersWithExpiredWork(cutoff);

  for (const uid of userIds) {
    if (Date.now() >= stopAt) {
      ok = false;
      break;
    }
    const claimed = await claimPurgeForUser(uid, cutoff);
    for (const row of claimed) {
      if (Date.now() >= stopAt) {
        ok = false;
        break;
      }
      if (!(await finishClaimedDelete(storage, row, "files.purge"))) {
        ok = false;
      }
    }
    if (Date.now() < stopAt) {
      await db
        .delete(tasks)
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.deletedAt, PURGING_TASK_SENTINEL),
            sql`not exists (select 1 from task_files f where f.task_id = ${tasks.id})`,
          ),
        );
    } else {
      ok = false;
    }
  }

  return { ok };
}

export async function purgeOrphanObjects(options: {
  now?: Date;
  storage?: StorageClient;
  stopAtMs?: number;
}): Promise<{ ok: boolean }> {
  const storage = options.storage ?? defaultStorage;
  if (!storage.isConfigured()) return { ok: true };
  const stopAt = options.stopAtMs ?? Number.POSITIVE_INFINITY;
  const nowMs = (options.now ?? new Date()).getTime();
  let ok = true;

  let listed;
  try {
    listed = await storage.listAllKeys();
  } catch (error) {
    console.error(formatLogError("files.orphans.list", error));
    return { ok: false };
  }
  if (listed.length === 0) return { ok: true };

  // Compare against DB rows read strictly after listing so uploads in flight are never deleted.
  const dbRows = await db
    .select({ userId: taskFiles.userId, taskId: taskFiles.taskId, id: taskFiles.id })
    .from(taskFiles);
  const known = new Set(dbRows.map((row) => objectKey(row.userId, row.taskId, row.id)));

  await pruneNoteFiles(nowMs);
  const attachments = await db.select({ id: noteFiles.id }).from(noteFiles);
  for (const { id } of attachments) known.add(noteFileKey(id));

  const journals = await db.select({ photos: journalEntries.photos }).from(journalEntries);
  for (const { photos } of journals) for (const id of photos) known.add(photoKey(id));

  for (const item of listed) {
    if (known.has(item.key)) continue;
    const ttl = item.key.startsWith(COURSE_PREVIEW_PREFIX) ? COURSE_PREVIEW_TTL : ORPHAN_MIN_AGE_MS;
    if (!item.lastModified || item.lastModified.getTime() > nowMs - ttl) continue;
    if (Date.now() >= stopAt) {
      ok = false;
      break;
    }
    try {
      await storage.deleteObject(item.key);
    } catch (error) {
      console.error(formatLogError("files.orphans.delete", error));
      ok = false;
    }
  }
  return { ok };
}

export async function purgeAllExpiredAndOrphans(
  now: Date,
  options?: { storage?: StorageClient; stopAtMs?: number },
): Promise<boolean> {
  const purged = await purgeExpiredFilesAndTasks({
    now,
    storage: options?.storage,
    stopAtMs: options?.stopAtMs,
  });
  const orphans = await purgeOrphanObjects({
    now,
    storage: options?.storage,
    stopAtMs: options?.stopAtMs,
  });
  return purged.ok && orphans.ok;
}

export async function deleteObjectsBestEffort(
  keys: string[],
  options?: { storage?: StorageClient; budgetMs?: number },
): Promise<{ deleted: number; remaining: number }> {
  const storage = options?.storage ?? defaultStorage;
  if (keys.length === 0 || !storage.isConfigured()) {
    return { deleted: 0, remaining: keys.length };
  }
  const budgetMs = Math.max(0, options?.budgetMs ?? CLEAR_STORAGE_BUDGET_MS);
  const deadline = Date.now() + budgetMs;
  let deleted = 0;

  for (const key of keys) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      console.error(formatLogError("files.clearDelete", new StorageError("S3_TIMEOUT")));
      break;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const work = Promise.resolve()
        .then(() => storage.deleteObject(key))
        .then(
          () => ({ kind: "ok" as const }),
          (error: unknown) => ({ kind: "error" as const, error }),
        );
      const timeout = new Promise<{ kind: "timeout" }>((resolve) => {
        timer = setTimeout(() => resolve({ kind: "timeout" }), remainingMs);
      });
      const outcome = await Promise.race([work, timeout]);
      if (outcome.kind === "timeout") {
        console.error(formatLogError("files.clearDelete", new StorageError("S3_TIMEOUT")));
        break;
      }
      if (outcome.kind === "error") {
        console.error(formatLogError("files.clearDelete", outcome.error));
        continue;
      }
      deleted++;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  return { deleted, remaining: keys.length - deleted };
}
