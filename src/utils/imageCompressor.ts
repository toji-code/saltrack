/**
 * Client-Side WebP/JPEG Image Compressor & Integrity Helper (Phase 4.2 V2)
 *
 * - Pure Canvas API (zero heavy external dependencies).
 * - Resizes longest edge to max 800px (EXIF metadata is stripped automatically by canvas redraw).
 * - Encodes to WebP (fallback to JPEG if WebP unsupported) at quality 0.72.
 * - Enforces a hard post-compression cap of 150 KB per photo.
 * - Computes SHA-256 hex digest of compressed bytes via `src/security/crypto.ts`.
 */

import { sha256Hex } from '../security/crypto';

export const DEFAULT_MAX_IMAGE_EDGE_PX = 800;
export const DEFAULT_IMAGE_QUALITY = 0.72;
export const MAX_COMPRESSED_PHOTO_BYTES = 150 * 1024; // 150 KB hard cap
export const BACKUP_PHOTO_AUTO_EXCLUDE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

export interface CompressedPhotoResult {
  id: string;
  dataUrl: string;
  mimeType: 'image/webp' | 'image/jpeg';
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  sha256: string;
}

export interface ImageCompressOptions {
  maxEdgePx?: number;
  quality?: number;
  maxBytes?: number;
}

export function validateImageMimeType(mimeType: string): boolean {
  return ALLOWED_IMAGE_MIME_TYPES.has(mimeType.trim().toLowerCase());
}

/**
 * Computes resized dimensions clamping the longest edge to `maxEdgePx` without upscaling.
 */
export function computeTargetDimensions(
  width: number,
  height: number,
  maxEdgePx: number = DEFAULT_MAX_IMAGE_EDGE_PX,
): { width: number; height: number } {
  if (width <= 0 || height <= 0 || maxEdgePx <= 0) {
    throw new RangeError('Image dimensions and maxEdgePx must be positive numbers.');
  }
  const longest = Math.max(width, height);
  if (longest <= maxEdgePx) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxEdgePx / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Enforces the hard post-compression byte limit (default 150 KB). */
export function validateCompressedSize(
  sizeBytes: number,
  maxBytes: number = MAX_COMPRESSED_PHOTO_BYTES,
): { ok: boolean; message: string | null } {
  if (sizeBytes <= maxBytes) {
    return { ok: true, message: null };
  }
  return {
    ok: false,
    message: `Compressed photo is ${formatBytes(sizeBytes)}, exceeding the ${formatBytes(maxBytes)} limit. Try cropping or capturing a closer frame.`,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Estimates decoded byte size of a base64 data URL. */
export function estimateDataUrlBytes(dataUrl: string | undefined): number {
  if (!dataUrl) return 0;
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return dataUrl.length;
  const base64Len = dataUrl.length - comma - 1;
  return Math.max(0, Math.floor((base64Len * 3) / 4));
}

export function estimateTotalPhotoBytes(
  workLogs: readonly { photo_proof_thumb_data_url?: string }[],
): number {
  let total = 0;
  for (const log of workLogs) {
    total += estimateDataUrlBytes(log.photo_proof_thumb_data_url);
  }
  return total;
}

/** Auto-disables bundling photos in `.saltrack` backups when total size exceeds 5 MB. */
export function shouldDefaultIncludePhotos(totalPhotoBytes: number): boolean {
  return totalPhotoBytes <= BACKUP_PHOTO_AUTO_EXCLUDE_BYTES;
}

function makePhotoId(): string {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? `photo-${globalThis.crypto.randomUUID()}`
    : `photo-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Compresses an uploaded/captured image File in the browser using Canvas redraw
 * (strips EXIF metadata automatically), encoding to WebP (JPEG fallback) and computing SHA-256.
 */
export async function compressImageToWebP(
  file: File,
  options: ImageCompressOptions = {},
): Promise<CompressedPhotoResult> {
  if (!validateImageMimeType(file.type)) {
    throw new Error(`Unsupported image type "${file.type || 'unknown'}". Please attach JPEG, PNG, or WebP.`);
  }

  const maxEdgePx = options.maxEdgePx ?? DEFAULT_MAX_IMAGE_EDGE_PX;
  const quality = options.quality ?? DEFAULT_IMAGE_QUALITY;
  const maxBytes = options.maxBytes ?? MAX_COMPRESSED_PHOTO_BYTES;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode selected image.'));
      el.src = objectUrl;
    });

    const target = computeTargetDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height, maxEdgePx);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable for image compression.');
    }

    // Redrawing strips EXIF metadata automatically
    ctx.drawImage(img, 0, 0, target.width, target.height);

    let dataUrl = canvas.toDataURL('image/webp', quality);
    let mimeType: 'image/webp' | 'image/jpeg' = 'image/webp';
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      mimeType = 'image/jpeg';
    }

    const bytes = dataUrlToBytes(dataUrl);
    const check = validateCompressedSize(bytes.byteLength, maxBytes);
    if (!check.ok) {
      throw new Error(check.message ?? 'Compressed image exceeds maximum allowed size.');
    }

    const sha256 = await sha256Hex(bytes);
    return {
      id: makePhotoId(),
      dataUrl,
      mimeType,
      originalBytes: file.size,
      compressedBytes: bytes.byteLength,
      width: target.width,
      height: target.height,
      sha256,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
