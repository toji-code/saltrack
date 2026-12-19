import { describe, expect, it } from 'vitest';
import {
  BACKUP_PHOTO_AUTO_EXCLUDE_BYTES,
  MAX_COMPRESSED_PHOTO_BYTES,
  computeTargetDimensions,
  formatBytes,
  shouldDefaultIncludePhotos,
  validateCompressedSize,
  validateImageMimeType,
} from './imageCompressor';

describe('Image Compressor Pure Helpers', () => {
  it('clamps longest edge to 800px while preserving aspect ratio and never upscaling', () => {
    expect(computeTargetDimensions(4000, 3000, 800)).toEqual({ width: 800, height: 600 });
    expect(computeTargetDimensions(1200, 2400, 800)).toEqual({ width: 400, height: 800 });
    expect(computeTargetDimensions(640, 480, 800)).toEqual({ width: 640, height: 480 });
    expect(() => computeTargetDimensions(0, 500, 800)).toThrow(RangeError);
  });

  it('validates allowed image MIME types and rejects non-images', () => {
    expect(validateImageMimeType('image/jpeg')).toBe(true);
    expect(validateImageMimeType('image/webp')).toBe(true);
    expect(validateImageMimeType('image/png')).toBe(true);
    expect(validateImageMimeType('application/pdf')).toBe(false);
    expect(validateImageMimeType('text/plain')).toBe(false);
  });

  it('enforces 150 KB hard post-compression size cap and 5 MB backup threshold', () => {
    expect(validateCompressedSize(68 * 1024, MAX_COMPRESSED_PHOTO_BYTES).ok).toBe(true);
    const over = validateCompressedSize(180 * 1024, MAX_COMPRESSED_PHOTO_BYTES);
    expect(over.ok).toBe(false);
    expect(over.message).toContain('180 KB');

    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(68 * 1024)).toBe('68 KB');
    expect(formatBytes(2.4 * 1024 * 1024)).toBe('2.4 MB');

    expect(shouldDefaultIncludePhotos(2 * 1024 * 1024)).toBe(true);
    expect(shouldDefaultIncludePhotos(BACKUP_PHOTO_AUTO_EXCLUDE_BYTES + 1)).toBe(false);
  });
});
