import { inflateRawSync } from "node:zlib";
import { ValidationError } from "./tasks.ts";

export const TASK_FILES_LIMIT = 10;
export const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_MAX_SIDE = 2000;
export const FILE_NAME_MAX = 200;

export const ALLOWED_FILE_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;

export type AllowedFileMime = (typeof ALLOWED_FILE_MIMES)[number];
export type AllowedImageMime = "image/jpeg" | "image/png" | "image/webp";
export type AllowedDocMime =
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const MIME_EXTENSIONS: Record<AllowedFileMime, readonly string[]> = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
};

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_FILE_MIMES);

export const DOCX_MIME: AllowedDocMime =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const XLSX_MIME: AllowedDocMime =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function isAllowedMime(value: unknown): value is AllowedFileMime {
  return typeof value === "string" && ALLOWED_MIME_SET.has(value);
}

export function isImageMime(mime: string): mime is AllowedImageMime {
  return mime === "image/jpeg" || mime === "image/png" || mime === "image/webp";
}

export function isDocumentMime(mime: string): mime is AllowedDocMime {
  return mime === "application/pdf" || mime === DOCX_MIME || mime === XLSX_MIME;
}

export function maxBytesForMime(mime: AllowedFileMime): number {
  return isImageMime(mime) ? IMAGE_MAX_BYTES : DOCUMENT_MAX_BYTES;
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot).toLowerCase();
}

export function sanitizeFileName(raw: unknown): string {
  if (typeof raw !== "string" || raw.includes("\0")) {
    throw new ValidationError("fileNameInvalid");
  }
  const normalizedSlashes = raw.replaceAll("\\", "/");
  const base = normalizedSlashes.slice(normalizedSlashes.lastIndexOf("/") + 1);
  // Replace CR, LF, and control characters so names never inject headers or break rows.
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFC");
  const len = [...cleaned].length;
  if (len < 1 || len > FILE_NAME_MAX || cleaned === "." || cleaned === "..") {
    throw new ValidationError("fileNameInvalid");
  }
  if (cleaned.startsWith(".")) {
    throw new ValidationError("fileNameInvalid");
  }
  return cleaned;
}

export type DeclaredFileInput = {
  name: unknown;
  type: unknown;
  size: unknown;
  width?: unknown;
  height?: unknown;
};

export type ValidatedDeclaredFile = {
  name: string;
  type: AllowedFileMime;
  size: number;
  width: number | null;
  height: number | null;
};

export function validateDeclaredFile(input: DeclaredFileInput): ValidatedDeclaredFile {
  const name = sanitizeFileName(input.name);
  if (!isAllowedMime(input.type)) {
    throw new ValidationError("fileTypeUnsupported");
  }
  const ext = extensionOf(name);
  if (!MIME_EXTENSIONS[input.type].includes(ext)) {
    throw new ValidationError("fileTypeUnsupported");
  }
  if (typeof input.size !== "number" || !Number.isSafeInteger(input.size) || input.size < 1) {
    throw new ValidationError("fileContentInvalid");
  }
  if (input.size > maxBytesForMime(input.type)) {
    throw new ValidationError("fileTooLarge");
  }
  if (isImageMime(input.type)) {
    const w = input.width;
    const h = input.height;
    if (
      typeof w !== "number" ||
      typeof h !== "number" ||
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w < 1 ||
      w > IMAGE_MAX_SIDE ||
      h < 1 ||
      h > IMAGE_MAX_SIDE
    ) {
      throw new ValidationError("fileContentInvalid");
    }
    return { name, type: input.type, size: input.size, width: w, height: h };
  }
  return { name, type: input.type, size: input.size, width: null, height: null };
}

function encodeRfc5987(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let out = "";
  for (const byte of bytes) {
    const isAttrChar =
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      (byte >= 0x30 && byte <= 0x39) ||
      byte === 0x21 ||
      byte === 0x23 ||
      byte === 0x24 ||
      byte === 0x26 ||
      byte === 0x2b ||
      byte === 0x2d ||
      byte === 0x2e ||
      byte === 0x5e ||
      byte === 0x5f ||
      byte === 0x60 ||
      byte === 0x7c ||
      byte === 0x7e;
    out += isAttrChar ? String.fromCharCode(byte) : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

export function buildContentDisposition(name: string, disposition: "inline" | "attachment"): string {
  const safe = sanitizeFileName(name);
  const ext = extensionOf(safe).replace(/[^a-z0-9.]/g, "");
  const asciiRaw = safe
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/_+/g, "_")
    .trim();
  const asciiFallback = asciiRaw && asciiRaw.replace(/[._ -]/g, "").length > 0 ? asciiRaw : `file${ext}`;
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeRfc5987(safe)}`;
}

function looksMarkup(bytes: Uint8Array): boolean {
  let i = 0;
  // Skip UTF-8 BOM and leading ASCII whitespace.
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) {
    i += 1;
  }
  return i < bytes.length && bytes[i] === 0x3c; // '<'
}

function readU16BE(b: Uint8Array, o: number): number {
  return (b[o] << 8) | b[o + 1];
}

function readU16LE(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}

function readU32BE(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function readU32LE(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function validDims(width: number, height: number): { width: number; height: number } | null {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    width > IMAGE_MAX_SIDE ||
    height < 1 ||
    height > IMAGE_MAX_SIDE
  ) {
    return null;
  }
  return { width, height };
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i]);
  return out;
}

function parsePng(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (bytes[i] !== sig[i]) return null;
  }
  if (readU32BE(bytes, 8) !== 13 || ascii(bytes, 12, 4) !== "IHDR") return null;
  return validDims(readU32BE(bytes, 16), readU32BE(bytes, 20));
}

function parseWebp(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 16) return null;
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") return null;
  const chunk = ascii(bytes, 12, 4);
  if (chunk === "VP8X") {
    if (bytes.length < 30) return null;
    const width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
    const height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
    return validDims(width, height);
  }
  if (chunk === "VP8 ") {
    if (bytes.length < 30) return null;
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = readU16LE(bytes, 26) & 0x3fff;
    const height = readU16LE(bytes, 28) & 0x3fff;
    return validDims(width, height);
  }
  if (chunk === "VP8L") {
    if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
    const bits = readU32LE(bytes, 21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    return validDims(width, height);
  }
  return null;
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function parseJpeg(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset++];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (offset + 2 > bytes.length) return null;
    const length = readU16BE(bytes, offset);
    if (length < 2 || offset + length > bytes.length) return null;
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (length < 7) return null;
      const height = readU16BE(bytes, offset + 3);
      const width = readU16BE(bytes, offset + 5);
      return validDims(width, height);
    }
    offset += length;
  }
  return null;
}

export function inspectImageHeader(
  mime: AllowedImageMime,
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (bytes.length === 0 || looksMarkup(bytes)) return null;
  if (mime === "image/png") return parsePng(bytes);
  if (mime === "image/webp") return parseWebp(bytes);
  return parseJpeg(bytes);
}

export function inspectPdfHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 8 || looksMarkup(bytes)) return false;
  const head = ascii(bytes, 0, 8);
  return /^%PDF-[12]\.[0-9]$/.test(head);
}

const ZIP_MAX_ENTRIES = 5000;
const ZIP_MAX_UNCOMPRESSED_TOTAL = 100 * 1024 * 1024;
const ZIP_MAX_RATIO = 100;
const ZIP_RATIO_EXEMPT_BYTES = 512 * 1024;
const CONTENT_TYPES_MAX_BYTES = 512 * 1024;

const MACRO_PATH_RE = /(?:^|\/)(?:vbaproject\.bin|vbadata\.xml)$|(?:vba|macro|activex)|\.(?:bas|cls|frm)$/i;
const MACRO_CONTENT_TYPE_RE = /macroEnabled|vbaProject|vbaData|activeX/i;

type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

function readZipEntryData(bytes: Uint8Array, entry: ZipEntry, maxOutput: number): Uint8Array | null {
  if (maxOutput < 0 || entry.uncompressedSize > maxOutput) return null;
  const lo = entry.localHeaderOffset;
  if (lo < 0 || lo + 30 > bytes.length) return null;
  if (
    bytes[lo] !== 0x50 ||
    bytes[lo + 1] !== 0x4b ||
    bytes[lo + 2] !== 0x03 ||
    bytes[lo + 3] !== 0x04
  ) {
    return null;
  }
  const nameLen = readU16LE(bytes, lo + 26);
  const extraLen = readU16LE(bytes, lo + 28);
  const dataStart = lo + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.length) return null;
  const slice = bytes.subarray(dataStart, dataEnd);
  if (entry.method === 0) {
    if (entry.compressedSize !== entry.uncompressedSize || slice.length !== entry.uncompressedSize) return null;
    return slice;
  }
  if (entry.method === 8) {
    try {
      // Node requires maxOutputLength >= 1, so allow 1 byte when validating empty deflated parts.
      const inflated = inflateRawSync(slice, { maxOutputLength: Math.max(1, maxOutput) });
      if (inflated.length !== entry.uncompressedSize || inflated.length > maxOutput) return null;
      return inflated;
    } catch {
      return null;
    }
  }
  return null;
}

export function inspectOoxmlZip(mime: typeof DOCX_MIME | typeof XLSX_MIME, bytes: Uint8Array): boolean {
  if (bytes.length < 30 || looksMarkup(bytes)) return false;
  if (
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    bytes[2] !== 0x03 ||
    bytes[3] !== 0x04
  ) {
    return false;
  }

  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset < 0) return false;
  const disk = readU16LE(bytes, eocdOffset + 4);
  const cdDisk = readU16LE(bytes, eocdOffset + 6);
  const entriesOnDisk = readU16LE(bytes, eocdOffset + 8);
  const totalEntries = readU16LE(bytes, eocdOffset + 10);
  const cdSize = readU32LE(bytes, eocdOffset + 12);
  const cdOffset = readU32LE(bytes, eocdOffset + 16);
  if (
    disk !== 0 ||
    cdDisk !== 0 ||
    entriesOnDisk !== totalEntries ||
    totalEntries === 0 ||
    totalEntries === 0xffff ||
    totalEntries > ZIP_MAX_ENTRIES ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    cdOffset + cdSize > eocdOffset
  ) {
    return false;
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;
  let contentTypesEntry: ZipEntry | null = null;
  let hasDocxMain = false;
  let hasXlsxMain = false;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdOffset + cdSize) return false;
    if (
      bytes[cursor] !== 0x50 ||
      bytes[cursor + 1] !== 0x4b ||
      bytes[cursor + 2] !== 0x01 ||
      bytes[cursor + 3] !== 0x02
    ) {
      return false;
    }
    const flags = readU16LE(bytes, cursor + 8);
    // Reject encrypted entries.
    if ((flags & 1) !== 0) return false;
    const method = readU16LE(bytes, cursor + 10);
    const compressedSize = readU32LE(bytes, cursor + 20);
    const uncompressedSize = readU32LE(bytes, cursor + 24);
    const nameLen = readU16LE(bytes, cursor + 28);
    const extraLen = readU16LE(bytes, cursor + 30);
    const commentLen = readU16LE(bytes, cursor + 32);
    const localHeaderOffset = readU32LE(bytes, cursor + 42);
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      cursor + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize
    ) {
      return false;
    }
    if (method !== 0 && method !== 8) return false;
    if (uncompressedSize === 0 && compressedSize > 16) return false;
    if (compressedSize === 0 && uncompressedSize > 0) return false;
    if (
      uncompressedSize > ZIP_RATIO_EXEMPT_BYTES &&
      uncompressedSize / Math.max(compressedSize, 1) > ZIP_MAX_RATIO
    ) {
      return false;
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > ZIP_MAX_UNCOMPRESSED_TOTAL) return false;

    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen)).replaceAll("\\", "/");
    if (name.includes("\0") || name.startsWith("/") || name.split("/").includes("..")) return false;
    const lower = name.toLowerCase();
    if (MACRO_PATH_RE.test(lower)) return false;

    const entry: ZipEntry = { name, method, compressedSize, uncompressedSize, localHeaderOffset };
    entries.push(entry);
    if (lower === "[content_types].xml") contentTypesEntry = entry;
    if (lower === "word/document.xml") hasDocxMain = true;
    if (lower === "xl/workbook.xml") hasXlsxMain = true;
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  if (cursor !== cdOffset + cdSize) return false;
  if (totalUncompressed / Math.max(bytes.length, 1) > ZIP_MAX_RATIO) return false;
  if (!contentTypesEntry) return false;
  if (mime === DOCX_MIME && (!hasDocxMain || hasXlsxMain)) return false;
  if (mime === XLSX_MIME && (!hasXlsxMain || hasDocxMain)) return false;

  // Verify no overlapping local file entries (blocks zbsm / overlapping-entry ZIP bombs).
  const sorted = [...entries].sort((a, b) => a.localHeaderOffset - b.localHeaderOffset);
  let previousEnd = 0;
  for (const entry of sorted) {
    const lo = entry.localHeaderOffset;
    if (lo < previousEnd || lo + 30 > cdOffset) return false;
    if (
      bytes[lo] !== 0x50 ||
      bytes[lo + 1] !== 0x4b ||
      bytes[lo + 2] !== 0x03 ||
      bytes[lo + 3] !== 0x04
    ) {
      return false;
    }
    const localNameLen = readU16LE(bytes, lo + 26);
    const localExtraLen = readU16LE(bytes, lo + 28);
    const dataEnd = lo + 30 + localNameLen + localExtraLen + entry.compressedSize;
    if (dataEnd > cdOffset) return false;
    previousEnd = dataEnd;
  }

  if (contentTypesEntry.uncompressedSize > CONTENT_TYPES_MAX_BYTES) return false;
  const contentTypesBytes = readZipEntryData(bytes, contentTypesEntry, CONTENT_TYPES_MAX_BYTES);
  if (!contentTypesBytes) return false;
  const contentTypesXml = decoder.decode(contentTypesBytes);
  if (MACRO_CONTENT_TYPE_RE.test(contentTypesXml)) return false;
  if (mime === DOCX_MIME && !contentTypesXml.includes("wordprocessingml.document.main+xml")) {
    return false;
  }
  if (mime === XLSX_MIME && !contentTypesXml.includes("spreadsheetml.sheet.main+xml")) {
    return false;
  }

  // Bounded inflate of remaining entries catches lying uncompressedSize headers in ZIP bombs.
  let remainingBudget = ZIP_MAX_UNCOMPRESSED_TOTAL - contentTypesBytes.length;
  for (const entry of entries) {
    if (entry === contentTypesEntry) continue;
    const cap = Math.min(entry.uncompressedSize, remainingBudget);
    const data = readZipEntryData(bytes, entry, cap);
    if (!data) return false;
    remainingBudget -= data.length;
    if (remainingBudget < 0) return false;
  }

  return true;
}
