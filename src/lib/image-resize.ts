export const CLIENT_IMAGE_MAX_SIDE = 2000;
export const CLIENT_IMAGE_TARGET_BYTES = 600 * 1024;
export const CLIENT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"]);
const IMAGE_INPUT_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

const DOC_EXTENSIONS: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export class ImageDecodeError extends Error {
  constructor() {
    super("fileDecodeFailed");
    this.name = "ImageDecodeError";
  }
}

export type PreparedUploadFile = {
  blob: Blob;
  name: string;
  type: string;
  width: number | null;
  height: number | null;
};

function getExt(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

export function isImageInputFile(file: Pick<File, "name" | "type">): boolean {
  const ext = getExt(file.name);
  if (IMAGE_EXTENSIONS.has(ext)) return true;
  if (IMAGE_INPUT_MIMES.has(file.type.toLowerCase())) return true;
  return file.type.toLowerCase().startsWith("image/");
}

export function documentMimeForFile(file: Pick<File, "name" | "type">): string | null {
  const ext = getExt(file.name);
  return DOC_EXTENSIONS[ext] ?? null;
}

export function replaceFileExtension(name: string, nextExt: ".webp" | ".jpg"): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const maxStem = Math.max(1, 200 - nextExt.length);
  const chars = [...stem];
  const safeStem = chars.length > maxStem ? chars.slice(0, maxStem).join("") : stem;
  return `${safeStem || "image"}${nextExt}`;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxSide = CLIENT_IMAGE_MAX_SIDE,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new ImageDecodeError();
  }
  const longest = Math.max(width, height);
  if (longest <= maxSide) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.min(maxSide, Math.round(width * scale))),
    height: Math.max(1, Math.min(maxSide, Math.round(height * scale))),
  };
}

type DecodedSource = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

async function decodeImage(file: File): Promise<DecodedSource> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          release: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall back to HTMLImageElement; browsers decode some formats only through <img>.
    }
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = "async";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new ImageDecodeError());
      el.src = objectUrl;
    });
    if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
      throw new ImageDecodeError();
    }
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(objectUrl),
    };
  } catch {
    URL.revokeObjectURL(objectUrl);
    throw new ImageDecodeError();
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: "image/webp" | "image/jpeg", quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

export async function prepareImageForUpload(file: File): Promise<PreparedUploadFile> {
  const decoded = await decodeImage(file);
  try {
    const { width, height } = computeScaledDimensions(decoded.width, decoded.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImageDecodeError();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    // Drawing onto canvas applies EXIF orientation and strips GPS/EXIF metadata.
    ctx.drawImage(decoded.source, 0, 0, width, height);

    const qualities = [0.82, 0.72, 0.62, 0.52, 0.42];
    let blob = await canvasToBlob(canvas, "image/webp", qualities[0]);
    let mime: "image/webp" | "image/jpeg" = "image/webp";

    if (!blob || blob.type !== "image/webp") {
      // Safari can fall back to PNG on WebP; repaint on white background and encode JPEG.
      mime = "image/jpeg";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(decoded.source, 0, 0, width, height);
      blob = await canvasToBlob(canvas, mime, qualities[0]);
    }

    if (!blob || blob.type !== mime) {
      throw new ImageDecodeError();
    }

    for (let i = 1; i < qualities.length && blob.size > CLIENT_IMAGE_TARGET_BYTES; i++) {
      const next = await canvasToBlob(canvas, mime, qualities[i]);
      if (next && next.type === mime) blob = next;
    }

    if (blob.size <= 0 || blob.size > CLIENT_IMAGE_MAX_BYTES) {
      throw new ImageDecodeError();
    }

    const ext = mime === "image/webp" ? ".webp" : ".jpg";
    return {
      blob,
      name: replaceFileExtension(file.name, ext),
      type: mime,
      width,
      height,
    };
  } finally {
    decoded.release();
  }
}

export function formatFileSize(bytes: number, locale: "en" | "vi"): string {
  const sep = locale === "vi" ? "," : ".";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1).replace(".", sep) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace(".", sep)} MB`;
}
