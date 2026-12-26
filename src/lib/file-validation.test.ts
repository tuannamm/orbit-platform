import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { test } from "node:test";
import {
  DOCX_MIME,
  DOCUMENT_MAX_BYTES,
  IMAGE_MAX_BYTES,
  XLSX_MIME,
  buildContentDisposition,
  inspectImageHeader,
  inspectOoxmlZip,
  inspectPdfHeader,
  sanitizeFileName,
  validateDeclaredFile,
} from "./file-validation.ts";
import { ValidationError } from "./tasks.ts";

function buildZip(
  entries: { name: string; data: Uint8Array; method?: 0 | 8; spoofUncompressedSize?: number; overlapOffset?: number }[],
): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  const encoder = new TextEncoder();
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const method = entry.method ?? 8;
    const payload = method === 8 ? new Uint8Array(deflateRawSync(entry.data)) : entry.data;
    const uncompressedSize = entry.spoofUncompressedSize ?? entry.data.length;
    const localOffset = entry.overlapOffset ?? offset;

    if (entry.overlapOffset === undefined) {
      const local = new Uint8Array(30 + nameBytes.length + payload.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(8, method, true);
      lv.setUint32(18, payload.length, true);
      lv.setUint32(22, uncompressedSize, true);
      lv.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);
      local.set(payload, 30 + nameBytes.length);
      locals.push(local);
      offset += local.length;
    }

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, uncompressedSize, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, localOffset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
  }

  const cdSize = centrals.reduce((sum, c) => sum + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + eocd.length);
  let pos = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function makePng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // IHDR
  dv.setUint32(16, width, false);
  dv.setUint32(20, height, false);
  return bytes;
}

export function makeJpeg(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(13);
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x09, 0x08], 0);
  const dv = new DataView(bytes.buffer);
  dv.setUint16(7, height, false);
  dv.setUint16(9, width, false);
  bytes.set([0xff, 0xd9], 11);
  return bytes;
}

export function makeWebpVp8x(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  const enc = new TextEncoder();
  bytes.set(enc.encode("RIFF"), 0);
  new DataView(bytes.buffer).setUint32(4, 22, true);
  bytes.set(enc.encode("WEBP"), 8);
  bytes.set(enc.encode("VP8X"), 12);
  new DataView(bytes.buffer).setUint32(16, 10, true);
  const w = width - 1;
  const h = height - 1;
  bytes[24] = w & 0xff;
  bytes[25] = (w >> 8) & 0xff;
  bytes[26] = (w >> 16) & 0xff;
  bytes[27] = h & 0xff;
  bytes[28] = (h >> 8) & 0xff;
  bytes[29] = (h >> 16) & 0xff;
  return bytes;
}

const enc = new TextEncoder();
const DOCX_CT = enc.encode(
  '<?xml version="1.0"?><Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
);
const XLSX_CT = enc.encode(
  '<?xml version="1.0"?><Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
);

test("sanitizeFileName strips paths and control chars while keeping quotes and Vietnamese", () => {
  assert.equal(sanitizeFileName("../../secret/dir\\Báo cáo \"Quý 4\"\r\n'mới'.pdf"), "Báo cáo \"Quý 4\" 'mới'.pdf");
  assert.throws(() => sanitizeFileName("bad\0.pdf"), ValidationError);
  assert.throws(() => sanitizeFileName("../.."), ValidationError);
  assert.throws(() => sanitizeFileName(".hidden"), ValidationError);
  assert.throws(() => sanitizeFileName("a".repeat(201)), ValidationError);
});

test("buildContentDisposition prevents CRLF and quote injection and encodes UTF-8", () => {
  const header = buildContentDisposition('..\\evil\\Báo cáo "Q4"\r\nX-Injected: 1.pdf', "attachment");
  assert.equal(/[\r\n]/.test(header), false);
  assert.match(header, /^attachment; filename="Bao cao _Q4_ X-Injected_ 1\.pdf"; filename\*=UTF-8''/);
  assert.ok(header.includes(encodeURIComponent("Báo")));
});

test("validateDeclaredFile enforces extensions, MIME match, sizes, and image dimensions", () => {
  assert.deepEqual(
    validateDeclaredFile({ name: "photo.jpg", type: "image/jpeg", size: 5000, width: 1200, height: 900 }),
    { name: "photo.jpg", type: "image/jpeg", size: 5000, width: 1200, height: 900 },
  );
  assert.throws(
    () => validateDeclaredFile({ name: "photo.heic", type: "image/heic", size: 1000, width: 100, height: 100 }),
    (e: unknown) => e instanceof ValidationError && e.key === "fileTypeUnsupported",
  );
  assert.throws(
    () => validateDeclaredFile({ name: "evil.html", type: "image/jpeg", size: 100, width: 10, height: 10 }),
    (e: unknown) => e instanceof ValidationError && e.key === "fileTypeUnsupported",
  );
  assert.throws(
    () => validateDeclaredFile({ name: "macro.docm", type: DOCX_MIME, size: 100 }),
    (e: unknown) => e instanceof ValidationError && e.key === "fileTypeUnsupported",
  );
  assert.throws(
    () => validateDeclaredFile({ name: "big.pdf", type: "application/pdf", size: DOCUMENT_MAX_BYTES + 1 }),
    (e: unknown) => e instanceof ValidationError && e.key === "fileTooLarge",
  );
  assert.throws(
    () => validateDeclaredFile({ name: "huge.jpg", type: "image/jpeg", size: IMAGE_MAX_BYTES + 1, width: 1000, height: 1000 }),
    (e: unknown) => e instanceof ValidationError && e.key === "fileTooLarge",
  );
  assert.throws(
    () => validateDeclaredFile({ name: "wide.jpg", type: "image/jpeg", size: 1000, width: 2001, height: 1000 }),
    (e: unknown) => e instanceof ValidationError && e.key === "fileContentInvalid",
  );
});

test("inspectImageHeader and inspectPdfHeader accept valid binaries and reject HTML/SVG disguises", () => {
  assert.deepEqual(inspectImageHeader("image/png", makePng(1200, 800)), { width: 1200, height: 800 });
  assert.equal(inspectImageHeader("image/png", makePng(2001, 800)), null);
  assert.deepEqual(inspectImageHeader("image/jpeg", makeJpeg(1500, 2000)), { width: 1500, height: 2000 });
  assert.deepEqual(inspectImageHeader("image/webp", makeWebpVp8x(800, 600)), { width: 800, height: 600 });

  assert.equal(inspectPdfHeader(enc.encode("%PDF-1.7\n%test")), true);
  assert.equal(inspectPdfHeader(enc.encode(" %PDF-1.7")), false);

  for (const evil of ["<html><script>alert(1)</script></html>", "  <?xml version='1.0'?><svg xmlns='http://www.w3.org/2000/svg'/>"]) {
    const buf = enc.encode(evil);
    assert.equal(inspectImageHeader("image/jpeg", buf), null);
    assert.equal(inspectImageHeader("image/png", buf), null);
    assert.equal(inspectImageHeader("image/webp", buf), null);
    assert.equal(inspectPdfHeader(buf), false);
  }
});

test("inspectOoxmlZip accepts valid DOCX/XLSX and rejects swapped, macro, overlapping, and bomb zips", () => {
  const validDocx = buildZip([
    { name: "[Content_Types].xml", data: DOCX_CT },
    { name: "word/document.xml", data: enc.encode("<document/>") },
  ]);
  const validXlsx = buildZip([
    { name: "[Content_Types].xml", data: XLSX_CT },
    { name: "xl/workbook.xml", data: enc.encode("<workbook/>") },
  ]);
  assert.equal(inspectOoxmlZip(DOCX_MIME, validDocx), true);
  assert.equal(inspectOoxmlZip(XLSX_MIME, validXlsx), true);
  // Swapped types rejected
  assert.equal(inspectOoxmlZip(DOCX_MIME, validXlsx), false);
  assert.equal(inspectOoxmlZip(XLSX_MIME, validDocx), false);

  // Macro file path rejected
  const vbaDocx = buildZip([
    { name: "[Content_Types].xml", data: DOCX_CT },
    { name: "word/document.xml", data: enc.encode("<document/>") },
    { name: "word/vbaProject.bin", data: enc.encode("macro") },
  ]);
  assert.equal(inspectOoxmlZip(DOCX_MIME, vbaDocx), false);

  // Macro content type rejected
  const macroCtDocx = buildZip([
    {
      name: "[Content_Types].xml",
      data: enc.encode('<Types><Override ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>'),
    },
    { name: "word/document.xml", data: enc.encode("<document/>") },
  ]);
  assert.equal(inspectOoxmlZip(DOCX_MIME, macroCtDocx), false);

  // Honest high-ratio ZIP bomb rejected
  const ratioBomb = buildZip([
    { name: "[Content_Types].xml", data: DOCX_CT },
    { name: "word/document.xml", data: new Uint8Array(2 * 1024 * 1024) },
  ]);
  assert.equal(inspectOoxmlZip(DOCX_MIME, ratioBomb), false);

  // Lying-header ZIP bomb rejected by bounded inflate
  const lyingBomb = buildZip([
    { name: "[Content_Types].xml", data: DOCX_CT },
    { name: "word/document.xml", data: new Uint8Array(2 * 1024 * 1024), spoofUncompressedSize: 100 },
  ]);
  assert.equal(inspectOoxmlZip(DOCX_MIME, lyingBomb), false);

  // Overlapping entry ZIP bomb rejected
  const overlapBomb = buildZip([
    { name: "[Content_Types].xml", data: DOCX_CT },
    { name: "word/document.xml", data: enc.encode("<document/>"), overlapOffset: 0 },
  ]);
  assert.equal(inspectOoxmlZip(DOCX_MIME, overlapBomb), false);
});

// Real DOCX produced by macOS textutil (8 deflated OOXML parts).
const TEXTUTIL_DOCX_B64 =
  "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";

// Standard OOXML XLSX generated with Python zipfile (ZIP_DEFLATED), including empty deflated part xl/printerSettings/empty.bin.
const STANDARD_XLSX_B64 =
  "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";

test("inspectOoxmlZip accepts real DOCX/XLSX fixtures and empty deflated or stored parts, while rejecting lying empty entries", () => {
  const realDocx = new Uint8Array(Buffer.from(TEXTUTIL_DOCX_B64, "base64"));
  const realXlsx = new Uint8Array(Buffer.from(STANDARD_XLSX_B64, "base64"));
  assert.equal(inspectOoxmlZip(DOCX_MIME, realDocx), true);
  assert.equal(inspectOoxmlZip(XLSX_MIME, realDocx), false);
  assert.equal(inspectOoxmlZip(XLSX_MIME, realXlsx), true);
  assert.equal(inspectOoxmlZip(DOCX_MIME, realXlsx), false);

  const emptyDeflatedDocx = buildZip([
    { name: "[Content_Types].xml", data: DOCX_CT },
    { name: "word/document.xml", data: enc.encode("<document/>") },
    { name: "word/empty.xml", data: new Uint8Array(0), method: 8 },
    { name: "word/empty/", data: new Uint8Array(0), method: 0 },
  ]);
  assert.equal(inspectOoxmlZip(DOCX_MIME, emptyDeflatedDocx), true);

  const lyingEmptyDeflatedDocx = buildZip([
    { name: "[Content_Types].xml", data: DOCX_CT },
    { name: "word/document.xml", data: enc.encode("<document/>") },
    { name: "word/empty.xml", data: enc.encode("x"), method: 8, spoofUncompressedSize: 0 },
  ]);
  assert.equal(inspectOoxmlZip(DOCX_MIME, lyingEmptyDeflatedDocx), false);
});
