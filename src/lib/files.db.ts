import assert from "node:assert/strict";
import crypto from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { after, test, type TestContext } from "node:test";
import { AwsClient } from "aws4fetch";
import { eq, inArray, sql } from "drizzle-orm";
import { projects, taskFiles, taskSeries, tasks, user } from "../db/schema.ts";
import { createIsolatedTestDatabase } from "./test-db.ts";
import { DOCX_MIME, XLSX_MIME } from "./file-validation.ts";
import { createS3StorageClient, getStorageConfig, objectKey, StorageError, type StorageClient } from "./storage.ts";
import type { ActionResult } from "./tasks.ts";

const isolated = await createIsolatedTestDatabase("files");
process.env.DATABASE_URL = isolated.databaseUrl;
process.env.QSTASH_URL = "http://127.0.0.1:1";

const { db } = await import("../db/index.ts");
const { createActions } = await import("./day.ts");
const { createProjectActions } = await import("./projects.ts");
const { createSeriesActions } = await import("./series.ts");
const { createClearDataActions } = await import("./clear-data.ts");
const { daily } = await import("./reminders.ts");
const { exportData } = await import("./export.ts");
const { createFileActions, fileReadResponse, purgeExpiredFilesAndTasks, purgeOrphanObjects, PURGING_TASK_SENTINEL } = await import("./files.ts");

const baseCfg = getStorageConfig();
const hasMinio = baseCfg !== null;
const testBucket = hasMinio ? `task-files-test-${crypto.randomBytes(4).toString("hex")}` : "";
const testBucketClient = hasMinio
  ? new AwsClient({
      accessKeyId: baseCfg.accessKeyId,
      secretAccessKey: baseCfg.secretAccessKey,
      service: "s3",
      region: baseCfg.region,
      retries: 0,
    })
  : null;
const minioStorage = hasMinio
  ? createS3StorageClient(() => ({ ...baseCfg, bucket: testBucket }))
  : createS3StorageClient();

if (hasMinio && testBucketClient) {
  const res = await testBucketClient.fetch(`${baseCfg.endpoint}/${testBucket}`, { method: "PUT" });
  if (!res.ok) throw new Error(`Could not create isolated test bucket: ${res.status}`);
}

after(async () => {
  if (hasMinio && testBucketClient) {
    try {
      const items = await minioStorage.listAllKeys();
      for (const item of items) await minioStorage.deleteObject(item.key).catch(() => {});
      await testBucketClient.fetch(`${baseCfg.endpoint}/${testBucket}`, { method: "DELETE" }).catch(() => {});
    } catch {}
  }
  await db.$client.end();
  await isolated.drop();
});

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

function unwrap<T>(res: ActionResult<T>): T {
  assert(res.ok && "data" in res, JSON.stringify(res));
  return res.data;
}

function makePng(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const dv = new DataView(b.buffer);
  dv.setUint32(8, 13, false);
  b.set([0x49, 0x48, 0x44, 0x52], 12);
  dv.setUint32(16, width, false);
  dv.setUint32(20, height, false);
  return b;
}

function buildZip(entries: { name: string; data: Uint8Array; spoofSize?: number }[]): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    const payload = new Uint8Array(deflateRawSync(e.data));
    const local = new Uint8Array(30 + nameBytes.length + payload.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, e.spoofSize ?? e.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(payload, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, e.spoofSize ?? e.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cdSize + eocd.length);
  let pos = 0;
  for (const p of [...locals, ...centrals, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

const enc = new TextEncoder();
const PDF_BYTES = enc.encode("%PDF-1.7\n1 0 obj <<>> endobj\n%%EOF\n");
const PNG_BYTES = makePng(640, 480);
const DOCX_BYTES = buildZip([
  {
    name: "[Content_Types].xml",
    data: enc.encode(
      '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
  },
  { name: "word/document.xml", data: enc.encode("<document/>") },
]);
const XLSX_BYTES = buildZip([
  {
    name: "[Content_Types].xml",
    data: enc.encode(
      '<Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
    ),
  },
  { name: "xl/workbook.xml", data: enc.encode("<workbook/>") },
]);

function makeMemoryStorage(clock: () => Date = () => new Date()): StorageClient & {
  objects: Map<string, { bytes: Uint8Array; contentType: string; lastModified?: Date }>;
  failAll: boolean;
  failDeleteKeys: Set<string>;
  deleteCalls: string[];
  onHeadObject?: (key: string) => Promise<void>;
  onDeleteObject?: (key: string) => Promise<void>;
  onListAllKeys?: () => Promise<void>;
  put(key: string, bytes: Uint8Array, contentType: string, lastModified?: Date): void;
} {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string; lastModified?: Date }>();
  const state: StorageClient & {
    objects: Map<string, { bytes: Uint8Array; contentType: string; lastModified?: Date }>;
    failAll: boolean;
    failDeleteKeys: Set<string>;
    deleteCalls: string[];
    onHeadObject?: (key: string) => Promise<void>;
    onDeleteObject?: (key: string) => Promise<void>;
    onListAllKeys?: () => Promise<void>;
    put(key: string, bytes: Uint8Array, contentType: string, lastModified?: Date): void;
  } = {
    objects,
    failAll: false,
    failDeleteKeys: new Set<string>(),
    deleteCalls: [],
    put(key, bytes, contentType, lastModified = clock()) {
      objects.set(key, { bytes, contentType, lastModified });
    },
    isConfigured: () => true,
    async signUpload({ key, contentType }: { key: string; contentType: string }) {
      if (state.failAll) throw new StorageError("S3_NETWORK");
      return { url: `https://mem.local/${key}`, method: "PUT" as const, headers: { "Content-Type": contentType } };
    },
    async signDownload({ key, contentType, contentDisposition }: { key: string; contentType: string; contentDisposition: string }) {
      if (state.failAll) throw new StorageError("S3_NETWORK");
      const q = new URLSearchParams({ "response-content-type": contentType, "response-content-disposition": contentDisposition });
      return `https://mem.local/${key}?${q.toString()}`;
    },
    async headObject(key: string) {
      if (state.onHeadObject) await state.onHeadObject(key);
      if (state.failAll) throw new StorageError("S3_NETWORK");
      const obj = objects.get(key);
      return obj ? { size: obj.bytes.length, contentType: obj.contentType } : null;
    },
    async getObjectBytes(key: string, range?: { start: number; end: number }) {
      if (state.failAll) throw new StorageError("S3_NETWORK");
      const obj = objects.get(key);
      if (!obj) return null;
      return range ? obj.bytes.subarray(range.start, range.end + 1) : obj.bytes;
    },
    async deleteObject(key: string) {
      state.deleteCalls.push(key);
      if (state.onDeleteObject) await state.onDeleteObject(key);
      if (state.failAll || state.failDeleteKeys.has(key)) throw new StorageError("S3_NETWORK");
      objects.delete(key);
    },
    async listAllKeys() {
      if (state.onListAllKeys) await state.onListAllKeys();
      if (state.failAll) throw new StorageError("S3_NETWORK");
      return [...objects.entries()].map(([key, obj]) => ({ key, lastModified: obj.lastModified }));
    },
  };
  return state;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function setupUsers(t: TestContext) {
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  await db.insert(user).values([a, b].map((id) => ({ id, name: "Files test", email: `${id}@files.test` })));
  t.after(() => db.delete(user).where(inArray(user.id, [a, b])));
  return { a, b };
}

test("database rejects attaching a file to another user's task", async (t) => {
  const { a, b } = await setupUsers(t);
  const [taskA] = await db.insert(tasks).values({ userId: a, title: "A task", durationMinutes: 30 }).returning();
  await assert.rejects(
    db.insert(taskFiles).values({
      userId: b,
      taskId: taskA.id,
      name: "steal.pdf",
      type: "application/pdf",
      size: 100,
      position: 0,
    }),
    (err: unknown) =>
      err instanceof Error &&
      (err.cause as { constraint?: string } | undefined)?.constraint === "task_files_user_id_task_id_tasks_user_id_id_fk",
  );
});

test("unconfigured storage reports not configured cleanly without breaking tasks", async (t) => {
  const { a } = await setupUsers(t);
  const [task] = await db.insert(tasks).values({ userId: a, title: "No storage", durationMinutes: 30 }).returning();
  const noneStorage: StorageClient = {
    isConfigured: () => false,
    signUpload: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    signDownload: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    headObject: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    getObjectBytes: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    deleteObject: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    listAllKeys: async () => [],
  };
  const filesA = createFileActions({ getUser: async () => ({ id: a }), revalidate() {}, storage: noneStorage });
  assert.deepEqual(await filesA.listTaskFiles(task.id), { ok: true, data: { configured: false, files: [] } });
  assert.deepEqual(
    await filesA.prepareUpload({ taskId: task.id, name: "a.pdf", type: "application/pdf", size: 10, width: null, height: null }),
    { ok: false, code: "invalid", error: "filesNotConfigured" },
  );
  const res = await fileReadResponse(new Request(`http://localhost/api/files/${crypto.randomUUID()}`), crypto.randomUUID(), {
    getUser: async () => ({ id: a }),
    storage: noneStorage,
  });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});

test("real MinIO: upload, wrong type/size, expired/altered links, disguised HTML/SVG, ZIP bomb, macro, Vietnamese name, parallel 10-file limit, log redaction", { skip: !hasMinio }, async (t) => {
  const { a, b } = await setupUsers(t);
  const now = new Date("2026-12-26T10:00:00Z");
  const dayA = createActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => now });
  const filesA = createFileActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => now, storage: minioStorage });
  const filesB = createFileActions({ getUser: async () => ({ id: b }), revalidate() {}, now: () => now, storage: minioStorage });
  const filesAnon = createFileActions({ getUser: async () => null, revalidate() {}, now: () => now, storage: minioStorage });

  const taskId = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: taskId, title: "MinIO task", durationMinutes: "30" }))).ok);
  const createdKeys: string[] = [];
  t.after(async () => {
    for (const k of createdKeys) await minioStorage.deleteObject(k).catch(() => {});
  });

  // Upload valid PDF with quotes, CRLF, Vietnamese letters, and path traversal parts
  const hostileName = '../../secret/dir\\Báo cáo "Quý 4"\r\n— Đề xuất.pdf';
  const prep = unwrap(
    await filesA.prepareUpload({ taskId, name: hostileName, type: "application/pdf", size: PDF_BYTES.length, width: null, height: null }),
  );
  const pdfKey = objectKey(a, taskId, prep.fileId);
  createdKeys.push(pdfKey);

  // Wrong Content-Type rejected by MinIO (403)
  const badType = await fetch(prep.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: PDF_BYTES });
  assert.equal(badType.status, 403);

  // Larger body than signed Content-Length rejected by MinIO (403)
  const bigger = new Uint8Array(PDF_BYTES.length + 10);
  bigger.set(PDF_BYTES);
  const badSize = await fetch(prep.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: bigger });
  assert.equal(badSize.status, 403);

  // Exact upload succeeds
  const okPut = await fetch(prep.uploadUrl, { method: "PUT", headers: prep.headers, body: PDF_BYTES });
  assert.equal(okPut.status, 200);
  const done = unwrap(await filesA.completeUpload(taskId, prep.fileId));
  assert.equal(done.file.name, 'Báo cáo "Quý 4" — Đề xuất.pdf');

  // Unauthenticated & other user blocked on every action and HTTP address
  assert.equal((await filesAnon.listTaskFiles(taskId)).ok, false);
  assert.equal((await filesAnon.prepareUpload({ taskId, name: "x.pdf", type: "application/pdf", size: 10, width: null, height: null })).ok, false);
  assert.equal((await filesAnon.completeUpload(taskId, prep.fileId)).ok, false);
  assert.equal((await filesAnon.cancelPendingUpload(taskId, prep.fileId)).ok, false);
  assert.equal((await filesAnon.deleteFile(taskId, prep.fileId)).ok, false);
  assert.equal((await filesAnon.restoreFile({ taskId, fileId: prep.fileId })).ok, false);

  assert.equal((await filesB.listTaskFiles(taskId)).ok, false);
  assert.equal((await filesB.prepareUpload({ taskId, name: "x.pdf", type: "application/pdf", size: 10, width: null, height: null })).ok, false);
  assert.equal((await filesB.completeUpload(taskId, prep.fileId)).ok, false);
  assert.equal((await filesB.deleteFile(taskId, prep.fileId)).ok, false);
  assert.equal((await filesB.restoreFile({ taskId, fileId: prep.fileId })).ok, false);
  // Cancel pending from B must not remove A's object
  assert.equal((await filesB.cancelPendingUpload(taskId, prep.fileId)).ok, true);
  assert.ok(await minioStorage.headObject(pdfKey));

  const anonHttp = await fileReadResponse(new Request(`http://localhost/api/files/${prep.fileId}`), prep.fileId, {
    getUser: async () => null,
    storage: minioStorage,
  });
  assert.equal(anonHttp.status, 401);
  assert.equal(anonHttp.headers.get("x-content-type-options"), "nosniff");

  const otherHttp = await fileReadResponse(new Request(`http://localhost/api/files/${prep.fileId}`), prep.fileId, {
    getUser: async () => ({ id: b }),
    storage: minioStorage,
  });
  assert.equal(otherHttp.status, 404);
  assert.equal(otherHttp.headers.get("x-content-type-options"), "nosniff");

  // Owner read returns 302 with safe headers and signed URL
  const ownerHttp = await fileReadResponse(new Request(`http://localhost/api/files/${prep.fileId}`), prep.fileId, {
    getUser: async () => ({ id: a }),
    storage: minioStorage,
  });
  assert.equal(ownerHttp.status, 302);
  assert.equal(ownerHttp.headers.get("x-content-type-options"), "nosniff");
  assert.equal(ownerHttp.headers.get("cache-control"), "private, no-store");
  const signedGet = ownerHttp.headers.get("location")!;
  assert.ok(signedGet);
  const fetched = await fetch(signedGet);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get("content-type"), "application/pdf");
  const disp = fetched.headers.get("content-disposition") ?? "";
  assert.equal(/[\r\n]/.test(disp), false);
  assert.ok(disp.startsWith("inline;"));

  // Altered link rejected by MinIO (403)
  const altered = new URL(signedGet);
  altered.searchParams.set("response-content-type", "text/html");
  assert.equal((await fetch(altered.toString())).status, 403);
  const alteredKey = signedGet.replace(prep.fileId, crypto.randomUUID());
  assert.equal((await fetch(alteredKey)).status, 403);

  // Expired link rejected by MinIO (403)
  const expiring = await minioStorage.signDownload({
    key: pdfKey,
    contentType: "application/pdf",
    contentDisposition: 'inline; filename="a.pdf"',
    expiresInSeconds: 1,
  });
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal((await fetch(expiring)).status, 403);

  // Disguised HTML/SVG as JPEG/PNG/PDF, ZIP bomb & macro DOCX all rejected AND object deleted from MinIO
  const badSamples: { name: string; type: string; bytes: Uint8Array; width: number | null; height: number | null }[] = [
    { name: "evil.jpg", type: "image/jpeg", bytes: enc.encode("<html><script>alert(1)</script></html>"), width: 100, height: 100 },
    { name: "evil.png", type: "image/png", bytes: enc.encode("<svg xmlns='http://www.w3.org/2000/svg'/>"), width: 100, height: 100 },
    { name: "evil.pdf", type: "application/pdf", bytes: enc.encode("<html>not a pdf</html>"), width: null, height: null },
    {
      name: "bomb.docx",
      type: DOCX_MIME,
      bytes: buildZip([
        { name: "[Content_Types].xml", data: enc.encode('<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>') },
        { name: "word/document.xml", data: new Uint8Array(2 * 1024 * 1024), spoofSize: 100 },
      ]),
      width: null,
      height: null,
    },
    {
      name: "macro.docx",
      type: DOCX_MIME,
      bytes: buildZip([
        { name: "[Content_Types].xml", data: enc.encode('<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>') },
        { name: "word/document.xml", data: enc.encode("<document/>") },
        { name: "word/vbaProject.bin", data: enc.encode("macro") },
      ]),
      width: null,
      height: null,
    },
  ];
  for (const sample of badSamples) {
    const p = unwrap(await filesA.prepareUpload({ taskId, name: sample.name, type: sample.type, size: sample.bytes.length, width: sample.width, height: sample.height }));
    const k = objectKey(a, taskId, p.fileId);
    createdKeys.push(k);
    assert.equal((await fetch(p.uploadUrl, { method: "PUT", headers: p.headers, body: Buffer.from(sample.bytes) })).status, 200);
    const comp = await filesA.completeUpload(taskId, p.fileId);
    assert.deepEqual(comp, { ok: false, code: "invalid", error: "fileContentInvalid" });
    assert.equal(await minioStorage.headObject(k), null, `${sample.name} object must be deleted`);
  }

  // Parallel 15 prepareUpload requests cannot exceed 10 files (1 PDF already ready -> 9 succeed, 6 fail)
  const parallelResults = await Promise.all(
    Array.from({ length: 15 }, (_, i) =>
      filesA.prepareUpload({ taskId, name: `pic-${i}.png`, type: "image/png", size: PNG_BYTES.length, width: 640, height: 480 }),
    ),
  );
  const succeeded = parallelResults.filter((r) => r.ok);
  const failed = parallelResults.filter((r) => !r.ok);
  assert.equal(succeeded.length, 9);
  assert.equal(failed.length, 6);
  for (const f of failed) assert.equal(f.error, "fileLimit");
  for (const s of succeeded) {
    if (s.ok) {
      await filesA.cancelPendingUpload(taskId, s.data.fileId);
    }
  }

  // Server log redaction check during forced failure
  const logged: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => logged.push(args.join(" "));
  try {
    const secretStorage = makeMemoryStorage();
    secretStorage.failAll = true;
    const failing = createFileActions({ getUser: async () => ({ id: a }), revalidate() {}, storage: secretStorage });
    const secretName = "SUPER_SECRET_FILENAME_XYZ.pdf";
    await failing.prepareUpload({ taskId, name: secretName, type: "application/pdf", size: PDF_BYTES.length, width: null, height: null });
    await fileReadResponse(new Request(`http://localhost/api/files/${prep.fileId}`), prep.fileId, {
      getUser: async () => ({ id: a }),
      storage: secretStorage,
    });
    for (const line of logged) {
      assert.doesNotMatch(line, /SUPER_SECRET_FILENAME_XYZ|https?:\/\/|X-Amz-Signature|orbitfssecretkey/);
      assert.equal(line.includes(pdfKey), false);
    }
  } finally {
    console.error = origError;
  }
});

test("deletion lifecycle: file undo, task delete/undo/purge, unreachable storage retry, clear data, project, series, abandoned uploads, orphans, export", async (t) => {
  const { a } = await setupUsers(t);
  const backing = hasMinio ? minioStorage : makeMemoryStorage();
  let failAll = false;
  const storage: StorageClient = {
    isConfigured: () => backing.isConfigured(),
    async signUpload(input) {
      if (failAll) throw new StorageError("S3_NETWORK");
      return backing.signUpload(input);
    },
    async signDownload(input) {
      if (failAll) throw new StorageError("S3_NETWORK");
      return backing.signDownload(input);
    },
    async headObject(key) {
      if (failAll) throw new StorageError("S3_NETWORK");
      return backing.headObject(key);
    },
    async getObjectBytes(key, range) {
      if (failAll) throw new StorageError("S3_NETWORK");
      return backing.getObjectBytes(key, range);
    },
    async deleteObject(key) {
      if (failAll) throw new StorageError("S3_NETWORK");
      return backing.deleteObject(key);
    },
    async listAllKeys() {
      if (failAll) throw new StorageError("S3_NETWORK");
      return backing.listAllKeys();
    },
  };
  const putRaw = async (key: string, bytes: Uint8Array, contentType: string) => {
    if (hasMinio) {
      const signed = await backing.signUpload({ key, contentType, contentLength: bytes.length });
      const res = await fetch(signed.url, { method: "PUT", headers: signed.headers, body: Buffer.from(bytes) });
      assert.equal(res.status, 200);
    } else {
      (backing as ReturnType<typeof makeMemoryStorage>).objects.set(key, { bytes, contentType });
    }
  };
  const existsRaw = async (key: string) => (await backing.headObject(key)) !== null;
  const countRaw = async () => (await backing.listAllKeys()).length;

  const baseNow = new Date();
  let clock = baseNow;

  const dayA = createActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => clock, storage });
  const projA = createProjectActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => clock });
  const seriesA = createSeriesActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => clock });
  const clearA = createClearDataActions({ getUser: async () => ({ id: a }), revalidate() {}, storage });
  const filesA = createFileActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => clock, storage });

  // Clean bucket before lifecycle assertions
  if (hasMinio) {
    for (const item of await backing.listAllKeys()) await backing.deleteObject(item.key);
  }

  async function attachFile(taskId: string, name: string, type: string, bytes: Uint8Array, w: number | null = null, h: number | null = null) {
    const prep = unwrap(await filesA.prepareUpload({ taskId, name, type, size: bytes.length, width: w, height: h }));
    const key = objectKey(a, taskId, prep.fileId);
    await putRaw(key, bytes, type);
    const done = unwrap(await filesA.completeUpload(taskId, prep.fileId));
    return { fileId: done.file.id, key };
  }

  // 1. File delete & undo
  const t1 = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: t1, title: "File undo", durationMinutes: "30" }))).ok);
  const f1 = await attachFile(t1, "report.pdf", "application/pdf", PDF_BYTES);
  const f2 = await attachFile(t1, "sheet.xlsx", XLSX_MIME, XLSX_BYTES);
  const delF1 = unwrap(await filesA.deleteFile(t1, f1.fileId));
  assert.ok(delF1.undo);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${f1.fileId}`), f1.fileId, { getUser: async () => ({ id: a }), storage })).status, 404);
  assert.equal(await existsRaw(f1.key), true);
  assert((await filesA.restoreFile(delF1.undo)).ok);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${f1.fileId}`), f1.fileId, { getUser: async () => ({ id: a }), storage })).status, 302);

  // Export includes ready files metadata only, no keys/contents
  const exported = await exportData(a, baseNow);
  assert.equal(exported.filesIncluded, false);
  assert.ok(exported.filesNote.includes("not included"));
  const expTask = exported.tasks.find((x) => x.id === t1);
  assert.deepEqual(expTask?.files, [
    { name: "report.pdf", type: "application/pdf", size: PDF_BYTES.length },
    { name: "sheet.xlsx", type: XLSX_MIME, size: XLSX_BYTES.length },
  ]);
  assert.equal(JSON.stringify(exported).includes(f1.key), false);

  // 2. Task delete hides files; undo restores; >24h with unreachable storage keeps rows; reachable purges objects then rows
  assert((await dayA.deleteTask(t1)).ok);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${f1.fileId}`), f1.fileId, { getUser: async () => ({ id: a }), storage })).status, 404);
  assert((await dayA.restoreTask(t1)).ok);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${f1.fileId}`), f1.fileId, { getUser: async () => ({ id: a }), storage })).status, 302);

  assert((await dayA.deleteTask(t1)).ok);
  // Abandoned pending upload >24h
  const tPending = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tPending, title: "Pending task", durationMinutes: "30" }))).ok);
  const pAbandoned = unwrap(await filesA.prepareUpload({ taskId: tPending, name: "abandoned.png", type: "image/png", size: PNG_BYTES.length, width: 640, height: 480 }));
  const pAbandonedKey = objectKey(a, tPending, pAbandoned.fileId);
  await putRaw(pAbandonedKey, PNG_BYTES, "image/png");

  // Orphan object with no DB row
  const orphanKey = objectKey(a, crypto.randomUUID(), crypto.randomUUID());
  await putRaw(orphanKey, PDF_BYTES, "application/pdf");

  // Advance clock > 24h; deleteTask with unreachable storage keeps rows safe
  clock = new Date(baseNow.getTime() + 25 * 60 * 60 * 1000);
  failAll = true;
  assert.equal((await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage })).ok, false);
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, t1))).length, 1);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, f1.fileId))).length, 1);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, pAbandoned.fileId))).length, 1);

  // Storage reachable again -> 6-hourly daily() removes objects + rows + task + abandoned upload + orphan
  failAll = false;
  assert.equal(await daily(clock, async () => {}, storage), 200);
  assert.equal(await existsRaw(f1.key), false);
  assert.equal(await existsRaw(f2.key), false);
  assert.equal(await existsRaw(pAbandonedKey), false);
  assert.equal(await existsRaw(orphanKey), false);
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, t1))).length, 0);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, pAbandoned.fileId))).length, 0);

  // 3. Project deleted with open tasks ("delete") + undo + purge
  const pRes = unwrap(await projA.addProject(form({ name: "Proj with file" })));
  const tProj = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tProj, title: "Proj task", projectId: pRes.project.id, durationMinutes: "30" }))).ok);
  const fProj = await attachFile(tProj, "doc.docx", DOCX_MIME, DOCX_BYTES);
  const delProj = unwrap(await projA.deleteProject(pRes.project.id, "delete"));
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${fProj.fileId}`), fProj.fileId, { getUser: async () => ({ id: a }), storage })).status, 404);
  assert((await projA.restoreProject(delProj.undo)).ok);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${fProj.fileId}`), fProj.fileId, { getUser: async () => ({ id: a }), storage })).status, 302);
  assert((await projA.deleteProject(pRes.project.id, "delete")).ok);

  // 4. Series repeat does NOT copy files; stopping series hides later session files, undo restores
  const tSeries = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tSeries, title: "Weekly file task", plannedDate: "2026-12-27", durationMinutes: "30" }))).ok);
  const fSeries = await attachFile(tSeries, "notes.pdf", "application/pdf", PDF_BYTES);
  assert((await dayA.updateTask(tSeries, form({ repeatsWeekly: "true" }))).ok);
  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, a));
  const sessions = await db.select().from(tasks).where(eq(tasks.seriesId, series.id));
  assert.ok(sessions.length >= 2);
  const otherSession = sessions.find((s) => s.id !== tSeries)!;
  assert.deepEqual(unwrap(await filesA.listTaskFiles(otherSession.id)).files, []);
  const fLater = await attachFile(otherSession.id, "later.pdf", "application/pdf", PDF_BYTES);
  const stopRes = await dayA.updateTask(tSeries, form({ repeatsWeekly: "false" }));
  assert.ok(stopRes.ok && stopRes.seriesStopUndo);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${fLater.fileId}`), fLater.fileId, { getUser: async () => ({ id: a }), storage })).status, 404);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${fSeries.fileId}`), fSeries.fileId, { getUser: async () => ({ id: a }), storage })).status, 302);
  assert((await seriesA.restoreSeries(stopRes.seriesStopUndo)).ok);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${fLater.fileId}`), fLater.fileId, { getUser: async () => ({ id: a }), storage })).status, 302);

  // 5. Clear data succeeds once DB is cleared even when storage is unreachable; orphan run cleans up later
  failAll = true;
  assert.equal((await clearA.clear()).ok, true);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.userId, a))).length, 0);
  assert.equal((await db.select().from(projects).where(eq(projects.userId, a))).length, 0);
  const [{ cnt }] = (await db.execute(sql`select count(*)::int as cnt from task_files where user_id = ${a}`)).rows as { cnt: number }[];
  assert.equal(cnt, 0);
  assert.ok((await countRaw()) >= 2);
  failAll = false;
  assert.equal((await purgeOrphanObjects({ now: new Date(baseNow.getTime() + 2 * 60 * 60 * 1000), storage })).ok, true);
  assert.equal(await countRaw(), 0);
});

test("clear data amendment 1: partial failure, down, unconfigured, DB rollback, and budget timeout", async (t) => {
  const { a } = await setupUsers(t);
  const baseNow = new Date("2026-12-26T10:00:00Z");
  const mem = makeMemoryStorage(() => baseNow);
  const dayA = createActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => baseNow, storage: mem });
  const filesA = createFileActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => baseNow, storage: mem });
  const clearA = createClearDataActions({ getUser: async () => ({ id: a }), revalidate() {}, storage: mem });

  async function addReadyFile(taskId: string, name: string) {
    const prep = unwrap(await filesA.prepareUpload({ taskId, name, type: "application/pdf", size: PDF_BYTES.length, width: null, height: null }));
    const key = objectKey(a, taskId, prep.fileId);
    mem.put(key, PDF_BYTES, "application/pdf", baseNow);
    const done = unwrap(await filesA.completeUpload(taskId, prep.fileId));
    return { fileId: done.file.id, key };
  }

  // Partial failure: 1st object deleted, 2nd fails -> clear succeeds, DB cleared, orphan run removes 2nd only after 1 hour
  const t1 = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: t1, title: "Partial clear", durationMinutes: "30" }))).ok);
  const f1 = await addReadyFile(t1, "first.pdf");
  const f2 = await addReadyFile(t1, "second.pdf");
  mem.failDeleteKeys.add(f2.key);
  assert.equal((await clearA.clear()).ok, true);
  assert.equal((await db.select().from(tasks).where(eq(tasks.userId, a))).length, 0);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.userId, a))).length, 0);
  assert.equal(mem.objects.has(f1.key), false);
  assert.equal(mem.objects.has(f2.key), true);

  mem.failDeleteKeys.clear();
  assert.equal((await purgeOrphanObjects({ now: new Date(baseNow.getTime() + 10 * 60 * 1000), storage: mem })).ok, true);
  assert.equal(mem.objects.has(f2.key), true);
  assert.equal((await purgeOrphanObjects({ now: new Date(baseNow.getTime() + 2 * 60 * 60 * 1000), storage: mem })).ok, true);
  assert.equal(mem.objects.has(f2.key), false);

  // Storage completely down -> clear succeeds, orphan run removes after 1 hour
  const t2 = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: t2, title: "Down clear", durationMinutes: "30" }))).ok);
  const f3 = await addReadyFile(t2, "third.pdf");
  mem.failAll = true;
  assert.equal((await clearA.clear()).ok, true);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.userId, a))).length, 0);
  assert.equal(mem.objects.has(f3.key), true);
  mem.failAll = false;
  assert.equal((await purgeOrphanObjects({ now: new Date(baseNow.getTime() + 2 * 60 * 60 * 1000), storage: mem })).ok, true);
  assert.equal(mem.objects.has(f3.key), false);

  // Storage unconfigured with existing file rows -> clear succeeds and clears DB
  const t3 = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: t3, title: "No config clear", durationMinutes: "30" }))).ok);
  await addReadyFile(t3, "fourth.pdf");
  const unconfigured: StorageClient = {
    isConfigured: () => false,
    signUpload: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    signDownload: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    headObject: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    getObjectBytes: async () => { throw new StorageError("S3_NOT_CONFIGURED"); },
    deleteObject: async () => { throw new Error("Must not call unconfigured storage"); },
    listAllKeys: async () => [],
  };
  const clearNoCfg = createClearDataActions({ getUser: async () => ({ id: a }), revalidate() {}, storage: unconfigured });
  assert.equal((await clearNoCfg.clear()).ok, true);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.userId, a))).length, 0);

  // DB rollback -> neither rows nor objects are deleted
  const t4 = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: t4, title: "Rollback clear", durationMinutes: "30" }))).ok);
  const f5 = await addReadyFile(t4, "fifth.pdf");
  mem.deleteCalls.length = 0;
  const trigName = `clear_files_fail_${a.replaceAll("-", "")}`;
  await db.execute(sql.raw(`CREATE FUNCTION ${trigName}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.user_id = '${a}' THEN RAISE EXCEPTION 'forced rollback'; END IF; RETURN NEW; END $$`));
  await db.execute(sql.raw(`CREATE TRIGGER ${trigName} BEFORE INSERT ON categories FOR EACH ROW EXECUTE FUNCTION ${trigName}()`));
  try {
    assert.deepEqual(await clearA.clear(), { ok: false, code: "error", error: "clearDataFailed" });
    assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, f5.fileId))).length, 1);
    assert.equal(mem.objects.has(f5.key), true);
    assert.equal(mem.deleteCalls.length, 0);
  } finally {
    await db.execute(sql.raw(`DROP TRIGGER ${trigName} ON categories`));
    await db.execute(sql.raw(`DROP FUNCTION ${trigName}()`));
  }

  // Time limit: hanging storage delete returns ok promptly without failing clear
  const releaseHang = deferred();
  const clearTimed = createClearDataActions({
    getUser: async () => ({ id: a }),
    revalidate() {},
    storage: mem,
    clearStorageBudgetMs: 120,
  });
  mem.onDeleteObject = async () => { await releaseHang.promise; };
  const started = Date.now();
  assert.equal((await clearTimed.clear()).ok, true);
  const elapsed = Date.now() - started;
  releaseHang.resolve();
  mem.onDeleteObject = undefined;
  assert.ok(elapsed < 1500, `Expected clear to finish within budget, took ${elapsed}ms`);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.userId, a))).length, 0);
});

test("deletion races: purge vs restoreFile, atomic task purge vs restores, cancel vs complete, rejected content, and orphan safety", async (t) => {
  const { a } = await setupUsers(t);
  const baseNow = new Date("2026-12-26T10:00:00Z");
  let clock = baseNow;
  const mem = makeMemoryStorage(() => clock);
  const dayA = createActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => clock, storage: mem });
  const projA = createProjectActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => clock });
  const seriesA = createSeriesActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => clock });
  const filesA = createFileActions({ getUser: async () => ({ id: a }), revalidate() {}, now: () => clock, storage: mem });

  async function addReadyFile(taskId: string, name: string) {
    const prep = unwrap(await filesA.prepareUpload({ taskId, name, type: "application/pdf", size: PDF_BYTES.length, width: null, height: null }));
    const key = objectKey(a, taskId, prep.fileId);
    mem.put(key, PDF_BYTES, "application/pdf", clock);
    const done = unwrap(await filesA.completeUpload(taskId, prep.fileId));
    return { fileId: done.file.id, key };
  }

  // 1a. Purge vs restoreFile (claim wins while deleteObject is paused)
  const tPurgeFile = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tPurgeFile, title: "Purge file race 1", durationMinutes: "30" }))).ok);
  const fRace1 = await addReadyFile(tPurgeFile, "race1.pdf");
  const delUndo1 = unwrap(await filesA.deleteFile(tPurgeFile, fRace1.fileId)).undo!;
  clock = new Date(baseNow.getTime() + 25 * 60 * 60 * 1000);
  const enteredDelete1 = deferred();
  const resumeDelete1 = deferred();
  mem.onDeleteObject = async () => {
    enteredDelete1.resolve();
    await resumeDelete1.promise;
  };
  const purgeRun1 = purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem });
  await enteredDelete1.promise;
  assert.deepEqual(await filesA.restoreFile(delUndo1), { ok: false, code: "invalid", error: "fileNotFound" });
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${fRace1.fileId}`), fRace1.fileId, { getUser: async () => ({ id: a }), storage: mem })).status, 404);
  assert.deepEqual(unwrap(await filesA.listTaskFiles(tPurgeFile)).files, []);
  resumeDelete1.resolve();
  mem.onDeleteObject = undefined;
  assert.deepEqual(await purgeRun1, { ok: true });
  assert.equal(mem.objects.has(fRace1.key), false);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, fRace1.fileId))).length, 0);

  // 1b. Purge vs restoreFile (restore wins before purge claims)
  clock = baseNow;
  const fRace2 = await addReadyFile(tPurgeFile, "race2.pdf");
  const delUndo2 = unwrap(await filesA.deleteFile(tPurgeFile, fRace2.fileId)).undo!;
  clock = new Date(baseNow.getTime() + 25 * 60 * 60 * 1000);
  assert.equal((await filesA.restoreFile(delUndo2)).ok, true);
  mem.deleteCalls.length = 0;
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: true });
  assert.equal(mem.deleteCalls.length, 0);
  assert.equal(mem.objects.has(fRace2.key), true);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${fRace2.fileId}`), fRace2.fileId, { getUser: async () => ({ id: a }), storage: mem })).status, 302);

  // 1c. Individually expired file with failing storage leaves row 'deleting' without blocking task restore or 10-file slot
  clock = baseNow;
  const tKeep = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tKeep, title: "Keep task", durationMinutes: "30" }))).ok);
  const fExp = await addReadyFile(tKeep, "expired.pdf");
  assert((await filesA.deleteFile(tKeep, fExp.fileId)).ok);
  clock = new Date(baseNow.getTime() + 25 * 60 * 60 * 1000);
  mem.failDeleteKeys.add(fExp.key);
  assert((await dayA.deleteTask(tKeep)).ok);
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: false });
  const [expRow] = await db.select().from(taskFiles).where(eq(taskFiles.id, fExp.fileId));
  assert.equal(expRow.status, "deleting");
  assert.equal((await dayA.restoreTask(tKeep)).ok, true);
  assert.deepEqual(unwrap(await filesA.listTaskFiles(tKeep)).files, []);
  // Does not consume one of the 10 active slots
  const ten = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      filesA.prepareUpload({ taskId: tKeep, name: `slot-${i}.pdf`, type: "application/pdf", size: PDF_BYTES.length, width: null, height: null }),
    ),
  );
  assert.equal(ten.filter((r) => r.ok).length, 10);
  mem.failDeleteKeys.clear();
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: true });
  assert.equal(mem.objects.has(fExp.key), false);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, fExp.fileId))).length, 0);

  // 2a. Atomic task purge vs restoreTask (claim wins, pauses on delete, then 2nd object fails -> task stays un-restorable until next run)
  clock = baseNow;
  const tAtomic1 = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tAtomic1, title: "Atomic 1", durationMinutes: "30" }))).ok);
  const fa1 = await addReadyFile(tAtomic1, "a1.pdf");
  const fa2 = await addReadyFile(tAtomic1, "a2.pdf");
  assert((await dayA.deleteTask(tAtomic1)).ok);
  clock = new Date(baseNow.getTime() + 25 * 60 * 60 * 1000);
  const enteredTaskDel = deferred();
  const resumeTaskDel = deferred();
  mem.onDeleteObject = async () => {
    enteredTaskDel.resolve();
    await resumeTaskDel.promise;
    mem.onDeleteObject = undefined;
  };
  mem.failDeleteKeys.add(fa2.key);
  const taskPurge = purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem });
  await enteredTaskDel.promise;
  assert.equal((await dayA.restoreTask(tAtomic1)).ok, false);
  resumeTaskDel.resolve();
  assert.deepEqual(await taskPurge, { ok: false });
  assert.equal((await dayA.restoreTask(tAtomic1)).ok, false);
  const [stillClaimedTask] = await db.select().from(tasks).where(eq(tasks.id, tAtomic1));
  assert.equal(stillClaimedTask.deletedAt?.getTime(), PURGING_TASK_SENTINEL.getTime());
  assert.equal(mem.objects.has(fa2.key), true);
  mem.failDeleteKeys.clear();
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: true });
  assert.equal(mem.objects.has(fa1.key), false);
  assert.equal(mem.objects.has(fa2.key), false);
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, tAtomic1))).length, 0);

  // 2b. Atomic task purge vs restoreTask (restore wins before purge claims)
  clock = baseNow;
  const tAtomic2 = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tAtomic2, title: "Atomic 2", durationMinutes: "30" }))).ok);
  const fb1 = await addReadyFile(tAtomic2, "b1.pdf");
  assert((await dayA.deleteTask(tAtomic2)).ok);
  clock = new Date(baseNow.getTime() + 25 * 60 * 60 * 1000);
  assert.equal((await dayA.restoreTask(tAtomic2)).ok, true);
  mem.deleteCalls.length = 0;
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: true });
  assert.equal(mem.deleteCalls.length, 0);
  assert.equal(mem.objects.has(fb1.key), true);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${fb1.fileId}`), fb1.fileId, { getUser: async () => ({ id: a }), storage: mem })).status, 302);

  // 2c. restoreProject and restoreSeries refuse tasks already claimed for purge
  clock = baseNow;
  const proj = unwrap(await projA.addProject(form({ name: "Claimed project" })));
  const tProj = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tProj, title: "Claimed proj task", projectId: proj.project.id, durationMinutes: "30" }))).ok);
  const fProj = await addReadyFile(tProj, "proj.pdf");
  const delProjUndo = unwrap(await projA.deleteProject(proj.project.id, "delete")).undo;
  clock = new Date(baseNow.getTime() + 25 * 60 * 60 * 1000);
  mem.failDeleteKeys.add(fProj.key);
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: false });
  const projRestored = unwrap(await projA.restoreProject(delProjUndo));
  assert.equal(projRestored.skipped, 1);
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, tProj)))[0].deletedAt?.getTime(), PURGING_TASK_SENTINEL.getTime());
  mem.failDeleteKeys.clear();
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: true });
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, tProj))).length, 0);

  clock = baseNow;
  const tSer = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tSer, title: "Claimed series", plannedDate: "2026-12-27", durationMinutes: "30" }))).ok);
  assert((await dayA.updateTask(tSer, form({ repeatsWeekly: "true" }))).ok);
  const [ser] = await db.select().from(taskSeries).where(eq(taskSeries.userId, a));
  const later = (await db.select().from(tasks).where(eq(tasks.seriesId, ser.id))).find((r) => r.id !== tSer)!;
  const fSer = await addReadyFile(later.id, "ser.pdf");
  const stopRes = await dayA.updateTask(tSer, form({ repeatsWeekly: "false" }));
  assert.ok(stopRes.ok && stopRes.seriesStopUndo);
  clock = new Date(baseNow.getTime() + 25 * 60 * 60 * 1000);
  mem.failDeleteKeys.add(fSer.key);
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: false });
  assert.equal((await seriesA.restoreSeries(stopRes.seriesStopUndo)).ok, true);
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, later.id)))[0].deletedAt?.getTime(), PURGING_TASK_SENTINEL.getTime());
  mem.failDeleteKeys.clear();
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: true });
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, later.id))).length, 0);

  // 3a. cancelPendingUpload vs completeUpload (cancel claims while complete is paused in headObject)
  clock = baseNow;
  const tCancel = crypto.randomUUID();
  assert((await dayA.addTask(form({ id: tCancel, title: "Cancel race", durationMinutes: "30" }))).ok);
  const pCancel1 = unwrap(await filesA.prepareUpload({ taskId: tCancel, name: "c1.pdf", type: "application/pdf", size: PDF_BYTES.length, width: null, height: null }));
  const kCancel1 = objectKey(a, tCancel, pCancel1.fileId);
  mem.put(kCancel1, PDF_BYTES, "application/pdf", clock);
  const enteredHead = deferred();
  const resumeHead = deferred();
  const enteredCancelDel = deferred();
  const resumeCancelDel = deferred();
  mem.onHeadObject = async () => {
    enteredHead.resolve();
    await resumeHead.promise;
    mem.onHeadObject = undefined;
  };
  mem.onDeleteObject = async () => {
    enteredCancelDel.resolve();
    await resumeCancelDel.promise;
    mem.onDeleteObject = undefined;
  };
  const completeRun1 = filesA.completeUpload(tCancel, pCancel1.fileId);
  await enteredHead.promise;
  const cancelRun1 = filesA.cancelPendingUpload(tCancel, pCancel1.fileId);
  await enteredCancelDel.promise;
  resumeHead.resolve();
  assert.deepEqual(await completeRun1, { ok: false, code: "invalid", error: "fileNotFound" });
  resumeCancelDel.resolve();
  assert.equal((await cancelRun1).ok, true);
  assert.equal(mem.objects.has(kCancel1), false);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, pCancel1.fileId))).length, 0);

  // 3b. cancelPendingUpload vs completeUpload (complete wins before cancel claims)
  const pCancel2 = unwrap(await filesA.prepareUpload({ taskId: tCancel, name: "c2.pdf", type: "application/pdf", size: PDF_BYTES.length, width: null, height: null }));
  const kCancel2 = objectKey(a, tCancel, pCancel2.fileId);
  mem.put(kCancel2, PDF_BYTES, "application/pdf", clock);
  assert.equal((await filesA.completeUpload(tCancel, pCancel2.fileId)).ok, true);
  mem.deleteCalls.length = 0;
  assert.equal((await filesA.cancelPendingUpload(tCancel, pCancel2.fileId)).ok, true);
  assert.equal(mem.deleteCalls.length, 0);
  assert.equal(mem.objects.has(kCancel2), true);
  assert.equal((await fileReadResponse(new Request(`http://localhost/api/files/${pCancel2.fileId}`), pCancel2.fileId, { getUser: async () => ({ id: a }), storage: mem })).status, 302);

  // 3c. cancelPendingUpload with failing storage leaves 'deleting' row cleaned up by next purge run
  const pCancel3 = unwrap(await filesA.prepareUpload({ taskId: tCancel, name: "c3.pdf", type: "application/pdf", size: PDF_BYTES.length, width: null, height: null }));
  const kCancel3 = objectKey(a, tCancel, pCancel3.fileId);
  mem.put(kCancel3, PDF_BYTES, "application/pdf", clock);
  mem.failDeleteKeys.add(kCancel3);
  assert.equal((await filesA.cancelPendingUpload(tCancel, pCancel3.fileId)).ok, true);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, pCancel3.fileId)))[0].status, "deleting");
  assert.deepEqual(await filesA.completeUpload(tCancel, pCancel3.fileId), { ok: false, code: "invalid", error: "fileNotFound" });
  mem.failDeleteKeys.clear();
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: true });
  assert.equal(mem.objects.has(kCancel3), false);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, pCancel3.fileId))).length, 0);

  // 4. Rejected content in completeUpload with failing storage claims 'deleting' and cleans up on next run
  const badBytes = enc.encode("<html>disguised</html>");
  const pBad = unwrap(await filesA.prepareUpload({ taskId: tCancel, name: "bad.pdf", type: "application/pdf", size: badBytes.length, width: null, height: null }));
  const kBad = objectKey(a, tCancel, pBad.fileId);
  mem.put(kBad, badBytes, "application/pdf", clock);
  mem.failDeleteKeys.add(kBad);
  assert.deepEqual(await filesA.completeUpload(tCancel, pBad.fileId), { ok: false, code: "invalid", error: "fileContentInvalid" });
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, pBad.fileId)))[0].status, "deleting");
  assert.deepEqual(await filesA.completeUpload(tCancel, pBad.fileId), { ok: false, code: "invalid", error: "fileNotFound" });
  mem.failDeleteKeys.clear();
  assert.deepEqual(await purgeExpiredFilesAndTasks({ userId: a, now: clock, storage: mem }), { ok: true });
  assert.equal(mem.objects.has(kBad), false);
  assert.equal((await db.select().from(taskFiles).where(eq(taskFiles.id, pBad.fileId))).length, 0);

  // 5. Orphan run skips < 1 hour, skips missing lastModified, deletes > 1 hour, and reads DB strictly after listing
  const youngKey = objectKey(a, crypto.randomUUID(), crypto.randomUUID());
  const noDateKey = objectKey(a, crypto.randomUUID(), crypto.randomUUID());
  const oldKey = objectKey(a, crypto.randomUUID(), crypto.randomUUID());
  const inflightFileId = crypto.randomUUID();
  const inflightKey = objectKey(a, tCancel, inflightFileId);
  mem.put(youngKey, PDF_BYTES, "application/pdf", new Date(baseNow.getTime() - 30 * 60 * 1000));
  mem.objects.set(noDateKey, { bytes: PDF_BYTES, contentType: "application/pdf", lastModified: undefined });
  mem.put(oldKey, PDF_BYTES, "application/pdf", new Date(baseNow.getTime() - 2 * 60 * 60 * 1000));
  mem.put(inflightKey, PDF_BYTES, "application/pdf", new Date(baseNow.getTime() - 2 * 60 * 60 * 1000));
  mem.onListAllKeys = async () => {
    mem.onListAllKeys = undefined;
    await db.insert(taskFiles).values({
      id: inflightFileId,
      userId: a,
      taskId: tCancel,
      name: "inflight.pdf",
      type: "application/pdf",
      size: PDF_BYTES.length,
      status: "pending",
      position: 99,
      createdAt: baseNow,
    });
  };
  assert.deepEqual(await purgeOrphanObjects({ now: baseNow, storage: mem }), { ok: true });
  assert.equal(mem.objects.has(youngKey), true);
  assert.equal(mem.objects.has(noDateKey), true);
  assert.equal(mem.objects.has(inflightKey), true);
  assert.equal(mem.objects.has(oldKey), false);
});

test("course preview cache survives orphan cleanup for seven days only", async () => {
  const now = new Date();
  const mem = makeMemoryStorage(() => now);
  const key = "course-previews/example";
  mem.put(key, PDF_BYTES, "application/json");
  await purgeOrphanObjects({ now: new Date(+now + 2 * 86400000), storage: mem });
  assert(mem.objects.has(key));
  await purgeOrphanObjects({ now: new Date(+now + 8 * 86400000), storage: mem });
  assert(!mem.objects.has(key));
});
