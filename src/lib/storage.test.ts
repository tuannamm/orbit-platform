import assert from "node:assert/strict";
import { test } from "node:test";
import { createS3StorageClient, getStorageConfig, objectKey } from "./storage.ts";

test("storage config returns null when any required env var is missing", () => {
  assert.equal(getStorageConfig({}), null);
  assert.equal(
    getStorageConfig({
      AWS_ACCESS_KEY_ID: "id",
      AWS_SECRET_ACCESS_KEY: "secret",
      AWS_ENDPOINT_URL_S3: "http://127.0.0.1:9010",
    }),
    null,
  );
  const cfg = getStorageConfig({
    AWS_ACCESS_KEY_ID: "id",
    AWS_SECRET_ACCESS_KEY: "secret",
    AWS_ENDPOINT_URL_S3: "http://127.0.0.1:9010/",
    AWS_REGION: "ap-southeast-1",
  });
  assert.deepEqual(cfg, {
    accessKeyId: "id",
    secretAccessKey: "secret",
    endpoint: "http://127.0.0.1:9010",
    region: "ap-southeast-1",
    bucket: "task-files",
  });
});

test("objectKey uses only ids, never file names", () => {
  assert.equal(objectKey("u1", "t1", "f1"), "u1/t1/f1");
});

test("presigned upload and download URLs are path-style with 5-minute expiry and bound headers", async () => {
  const storage = createS3StorageClient(() => ({
    accessKeyId: "ak_test",
    secretAccessKey: "sk_test",
    endpoint: "https://storage.example.test",
    region: "ap-southeast-1",
    bucket: "task-files",
  }));

  const up = await storage.signUpload({
    key: objectKey("user-1", "task-1", "file-1"),
    contentType: "application/pdf",
    contentLength: 12345,
  });
  const upUrl = new URL(up.url);
  assert.equal(up.method, "PUT");
  assert.deepEqual(up.headers, { "Content-Type": "application/pdf" });
  assert.equal(upUrl.pathname, "/task-files/user-1/task-1/file-1");
  assert.equal(upUrl.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(upUrl.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
  const signedHeaders = upUrl.searchParams.get("X-Amz-SignedHeaders") ?? "";
  assert.ok(signedHeaders.includes("content-length"), signedHeaders);
  assert.ok(signedHeaders.includes("content-type"), signedHeaders);

  const downUrl = new URL(
    await storage.signDownload({
      key: objectKey("user-1", "task-1", "file-1"),
      contentType: "application/pdf",
      contentDisposition: 'inline; filename="report.pdf"; filename*=UTF-8\'\'report.pdf',
    }),
  );
  assert.equal(downUrl.pathname, "/task-files/user-1/task-1/file-1");
  assert.equal(downUrl.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(downUrl.searchParams.get("response-content-type"), "application/pdf");
  assert.ok(downUrl.searchParams.get("response-content-disposition")?.startsWith("inline;"));
});
