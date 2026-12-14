import "server-only";
import sharp from "sharp";
import exifr from "exifr";
import crypto from "node:crypto";

export interface PhotoCheckThresholds {
  minWidthPx: number;
  minHeightPx: number;
  maxDarknessMean: number;
  minContrastStdDev: number;
  minBlurVariance: number;
  staleCaptureHours: number;
}

export interface PhotoAnalysis {
  sha256: string;
  perceptualHash: string | null;
  width: number | null;
  height: number | null;
  exifCapturedAt: Date | null;
  exifDeviceModel: string | null;
  exifHadGps: boolean;
  flags: string[];
  /** GPS/EXIF-stripped, re-oriented copy safe to show the counterparty/admin.
   *  Empty when rejectionReason is set — never read in that case. */
  displayBuffer: Buffer;
  /** null = accepted. Set = a clear, user-facing reason to show and let them retake. */
  rejectionReason: string | null;
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function isImageType(mimeType: string): boolean {
  return IMAGE_TYPES.has(mimeType);
}

/** Bit-distance between two same-length hex-encoded hashes; max (most different) if lengths differ. */
export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      distance += x & 1;
      x >>= 1;
    }
  }
  return distance;
}

function rejected(
  sha256: string,
  reason: string,
  width: number | null,
  height: number | null
): PhotoAnalysis {
  return {
    sha256,
    perceptualHash: null,
    width,
    height,
    exifCapturedAt: null,
    exifDeviceModel: null,
    exifHadGps: false,
    flags: [],
    displayBuffer: Buffer.alloc(0),
    rejectionReason: reason,
  };
}

/** 8x8 grayscale average hash — cheap, good enough to catch an unmodified or lightly re-compressed reused photo. */
async function computeAverageHash(buffer: Buffer): Promise<string> {
  const { data } = await sharp(buffer)
    .resize(8, 8, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const mean = data.reduce((sum, v) => sum + v, 0) / data.length;
  let bits = "";
  for (const v of data) bits += v >= mean ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

/** Laplacian variance on a downscaled grayscale copy — a standard, cheap blur-detection proxy. */
async function computeBlurVariance(buffer: Buffer): Promise<number> {
  const { data, info } = await sharp(buffer)
    .resize(200, 200, { fit: "inside", withoutEnlargement: true })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const laplacian: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap = -4 * data[idx] + data[idx - 1] + data[idx + 1] + data[idx - w] + data[idx + w];
      laplacian.push(lap);
    }
  }
  if (laplacian.length === 0) return 0;
  const mean = laplacian.reduce((s, v) => s + v, 0) / laplacian.length;
  return laplacian.reduce((s, v) => s + (v - mean) ** 2, 0) / laplacian.length;
}

/**
 * Runs every quality/authenticity check on an uploaded image (video, e.g. a
 * dispatch clip, passes through untouched — no frame-level checks here) and
 * produces a GPS/EXIF-stripped display copy. Perceptual-hash duplicate
 * detection happens in the caller (src/lib/upload.ts), which has the DB
 * access this module deliberately doesn't.
 */
export async function analyzePhoto(
  buffer: Buffer,
  mimeType: string,
  thresholds: PhotoCheckThresholds
): Promise<PhotoAnalysis> {
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  if (!isImageType(mimeType)) {
    return {
      sha256,
      perceptualHash: null,
      width: null,
      height: null,
      exifCapturedAt: null,
      exifDeviceModel: null,
      exifHadGps: false,
      flags: [],
      displayBuffer: buffer,
      rejectionReason: null,
    };
  }

  let metadata: { width?: number; height?: number };
  try {
    metadata = await sharp(buffer).metadata();
  } catch {
    return rejected(sha256, "We couldn't read that image. Please try a different photo.", null, null);
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width < thresholds.minWidthPx || height < thresholds.minHeightPx) {
    return rejected(
      sha256,
      "This photo is too small to use as evidence. Please take a clearer, higher-resolution photo.",
      width,
      height
    );
  }

  let exif: Record<string, unknown> | null = null;
  try {
    exif = await exifr.parse(buffer, { gps: true, tiff: true, exif: true });
  } catch {
    exif = null;
  }
  const dateTimeOriginal = exif?.["DateTimeOriginal"];
  const createDate = exif?.["CreateDate"];
  const exifCapturedAt: Date | null =
    dateTimeOriginal instanceof Date ? dateTimeOriginal : createDate instanceof Date ? createDate : null;
  const make = exif?.["Make"];
  const model = exif?.["Model"];
  const deviceModel =
    [typeof make === "string" ? make : null, typeof model === "string" ? model : null]
      .filter(Boolean)
      .join(" ")
      .trim() || null;
  const latitude = exif?.["latitude"];
  const longitude = exif?.["longitude"];
  const hadGps = typeof latitude === "number" && typeof longitude === "number";
  const hasCameraMetadata = Boolean(deviceModel);

  // Screenshot heuristic: PNG + zero camera metadata + no capture timestamp
  // is the classic signature of a device screenshot rather than a camera photo.
  if (mimeType === "image/png" && !hasCameraMetadata && !exifCapturedAt) {
    return rejected(
      sha256,
      "This looks like a screenshot, not a photo of the item. Please take an actual photo.",
      width,
      height
    );
  }

  const stats = await sharp(buffer).greyscale().stats();
  const channel = stats.channels[0];
  if (channel.mean < thresholds.maxDarknessMean) {
    return rejected(
      sha256,
      "This photo is too dark to use as evidence. Please retake it somewhere with better light.",
      width,
      height
    );
  }
  if (channel.stdev < thresholds.minContrastStdDev) {
    return rejected(
      sha256,
      "This photo looks blank or near-blank. Please take a clear photo of the actual item.",
      width,
      height
    );
  }

  const blurVariance = await computeBlurVariance(buffer);
  if (blurVariance < thresholds.minBlurVariance) {
    return rejected(
      sha256,
      "This photo looks too blurry to use as evidence. Please hold steady and retake it.",
      width,
      height
    );
  }

  const perceptualHash = await computeAverageHash(buffer);
  const flags: string[] = [];
  if (!hasCameraMetadata) flags.push("NO_CAMERA_METADATA");
  if (!exifCapturedAt) {
    flags.push("MISSING_CAPTURE_DATE");
  } else if (Date.now() - exifCapturedAt.getTime() > thresholds.staleCaptureHours * 60 * 60 * 1000) {
    flags.push("STALE_CAPTURE_DATE");
  }

  // Re-orient (bake in EXIF rotation) then strip ALL metadata — sharp's
  // default output already drops EXIF/GPS unless .withMetadata() is called,
  // which we deliberately never do — before this copy is ever shown to anyone.
  const displayBuffer = await sharp(buffer).rotate().toBuffer();

  return {
    sha256,
    perceptualHash,
    width,
    height,
    exifCapturedAt,
    exifDeviceModel: deviceModel,
    exifHadGps: hadGps,
    flags,
    displayBuffer,
    rejectionReason: null,
  };
}
