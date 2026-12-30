import { AwsClient } from "aws4fetch";

export const COURSE_PREVIEW_PREFIX = "course-previews/";
export const COURSE_PREVIEW_TTL = 7 * 86400000;
export const TASK_FILES_BUCKET = "task-files";
export const SIGNED_URL_EXPIRES_SECONDS = 300;

export type StorageConfig = {
  accessKeyId: string;
  secretAccessKey: string;
  endpoint: string;
  region: string;
  bucket: string;
};

export class StorageError extends Error {
  code: string;
  status?: number;
  constructor(code: string, status?: number) {
    super(code);
    this.name = "StorageError";
    this.code = code;
    this.status = status;
  }
}

export function getStorageConfig(env: Partial<Record<string, string | undefined>> = process.env): StorageConfig | null {
  const accessKeyId = env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY?.trim();
  const rawEndpoint = env.AWS_ENDPOINT_URL_S3?.trim();
  const region = env.AWS_REGION?.trim();
  if (!accessKeyId || !secretAccessKey || !rawEndpoint || !region) return null;
  let endpoint: string;
  try {
    const parsed = new URL(rawEndpoint);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    endpoint = rawEndpoint.replace(/\/+$/, "");
  } catch {
    return null;
  }
  return { accessKeyId, secretAccessKey, endpoint, region, bucket: TASK_FILES_BUCKET };
}

export function isStorageConfigured(env: Partial<Record<string, string | undefined>> = process.env): boolean {
  return getStorageConfig(env) !== null;
}

export function objectKey(userId: string, taskId: string, fileId: string): string {
  return `${userId}/${taskId}/${fileId}`;
}

export type SignedUpload = {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
};

export type StoredObjectInfo = {
  size: number;
  contentType: string | null;
};

export type ListedObject = {
  key: string;
  lastModified?: Date;
  size?: number;
};

export interface StorageClient {
  isConfigured(): boolean;
  signUpload(input: {
    key: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds?: number;
  }): Promise<SignedUpload>;
  signDownload(input: {
    key: string;
    contentType: string;
    contentDisposition: string;
    expiresInSeconds?: number;
  }): Promise<string>;
  headObject(key: string): Promise<StoredObjectInfo | null>;
  getObjectBytes(key: string, range?: { start: number; end: number }): Promise<Uint8Array | null>;
  deleteObject(key: string): Promise<void>;
  listAllKeys(): Promise<ListedObject[]>;
}

function unescapeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function parseListObjectsXml(xml: string): {
  items: ListedObject[];
  isTruncated: boolean;
  nextToken?: string;
} {
  const items: ListedObject[] = [];
  const blockRe = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(xml)) !== null) {
    const block = match[1];
    const keyMatch = /<Key>([\s\S]*?)<\/Key>/.exec(block);
    if (!keyMatch) continue;
    const modMatch = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block);
    const parsedDate = modMatch ? new Date(unescapeXml(modMatch[1].trim())) : undefined;
    items.push({
      key: unescapeXml(keyMatch[1]),
      size: Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1]),
      lastModified: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : undefined,
    });
  }
  const truncatedMatch = /<IsTruncated>\s*(true|false)\s*<\/IsTruncated>/i.exec(xml);
  const nextTokenMatch = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml);
  return {
    items,
    isTruncated: truncatedMatch?.[1].toLowerCase() === "true",
    nextToken: nextTokenMatch ? unescapeXml(nextTokenMatch[1]) : undefined,
  };
}

function objectUrl(config: StorageConfig, key: string): URL {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  return new URL(`${config.endpoint}/${encodeURIComponent(config.bucket)}/${encodedKey}`);
}

function mapFetchError(error: unknown): StorageError {
  if (error instanceof StorageError) return error;
  if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return new StorageError("S3_TIMEOUT");
  }
  return new StorageError("S3_NETWORK");
}

export function createS3StorageClient(
  getConfig: () => StorageConfig | null = () => getStorageConfig(),
): StorageClient {
  let cachedKey = "";
  let cachedClient: AwsClient | null = null;

  function requireClient(): { config: StorageConfig; client: AwsClient } {
    const config = getConfig();
    if (!config) throw new StorageError("S3_NOT_CONFIGURED");
    const sig = `${config.endpoint}|${config.region}|${config.accessKeyId}|${config.secretAccessKey}`;
    if (!cachedClient || cachedKey !== sig) {
      cachedClient = new AwsClient({
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        service: "s3",
        region: config.region,
        retries: 0,
      });
      cachedKey = sig;
    }
    return { config, client: cachedClient };
  }

  return {
    isConfigured() {
      return getConfig() !== null;
    },

    async signUpload({ key, contentType, contentLength, expiresInSeconds = SIGNED_URL_EXPIRES_SECONDS }) {
      const { config, client } = requireClient();
      const url = objectUrl(config, key);
      url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
      const signed = await client.sign(url.toString(), {
        method: "PUT",
        headers: {
          "content-type": contentType,
          "content-length": String(contentLength),
        },
        // aws4fetch omits content-type and content-length unless allHeaders is set.
        aws: { signQuery: true, allHeaders: true },
      });
      return {
        url: signed.url,
        method: "PUT",
        headers: { "Content-Type": contentType },
      };
    },

    async signDownload({ key, contentType, contentDisposition, expiresInSeconds = SIGNED_URL_EXPIRES_SECONDS }) {
      const { config, client } = requireClient();
      const url = objectUrl(config, key);
      url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
      url.searchParams.set("response-content-type", contentType);
      url.searchParams.set("response-content-disposition", contentDisposition);
      const signed = await client.sign(url.toString(), {
        method: "GET",
        aws: { signQuery: true },
      });
      return signed.url;
    },

    async headObject(key) {
      const { config, client } = requireClient();
      try {
        const res = await client.fetch(objectUrl(config, key).toString(), {
          method: "HEAD",
          signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 404) return null;
        if (!res.ok) throw new StorageError(`S3_${res.status}`, res.status);
        const rawLength = res.headers.get("content-length");
        const size = rawLength !== null ? Number(rawLength) : NaN;
        if (!Number.isSafeInteger(size) || size < 0) throw new StorageError("S3_INVALID_LENGTH");
        return { size, contentType: res.headers.get("content-type") };
      } catch (error) {
        throw mapFetchError(error);
      }
    },

    async getObjectBytes(key, range) {
      const { config, client } = requireClient();
      try {
        const headers: Record<string, string> = {};
        if (range) headers.Range = `bytes=${range.start}-${range.end}`;
        const res = await client.fetch(objectUrl(config, key).toString(), {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(15_000),
        });
        if (res.status === 404) return null;
        if (!res.ok) throw new StorageError(`S3_${res.status}`, res.status);
        return new Uint8Array(await res.arrayBuffer());
      } catch (error) {
        throw mapFetchError(error);
      }
    },

    async deleteObject(key) {
      const { config, client } = requireClient();
      try {
        const res = await client.fetch(objectUrl(config, key).toString(), {
          method: "DELETE",
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok || res.status === 404) return;
        throw new StorageError(`S3_${res.status}`, res.status);
      } catch (error) {
        throw mapFetchError(error);
      }
    },

    async listAllKeys() {
      const { config, client } = requireClient();
      const results: ListedObject[] = [];
      let continuationToken: string | undefined;
      for (let page = 0; page < 1000; page++) {
        const url = new URL(`${config.endpoint}/${encodeURIComponent(config.bucket)}`);
        url.searchParams.set("list-type", "2");
        if (continuationToken) url.searchParams.set("continuation-token", continuationToken);
        let res: Response;
        try {
          res = await client.fetch(url.toString(), {
            method: "GET",
            signal: AbortSignal.timeout(10_000),
          });
        } catch (error) {
          throw mapFetchError(error);
        }
        if (!res.ok) throw new StorageError(`S3_${res.status}`, res.status);
        const parsed = parseListObjectsXml(await res.text());
        results.push(...parsed.items);
        if (!parsed.isTruncated || !parsed.nextToken) break;
        continuationToken = parsed.nextToken;
      }
      return results;
    },
  };
}

export const defaultStorage = createS3StorageClient();
