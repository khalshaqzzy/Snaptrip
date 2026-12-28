import { SnaptripError } from '@snaptrip/shared';

export const MAX_PHOTOS_PER_TRIP = 20;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export function detectPhotoMimeType(
  bytes: Uint8Array,
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  const head = String.fromCharCode(...bytes.slice(0, 12));
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

/** Checks for an 'Exif' marker in the file header bytes (JPEG APP1, WebP EXIF chunk, PNG eXIf). */
export function hasExifMetadata(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 65_536);
  for (let i = 0; i <= limit - 4; i++) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const d = bytes[i + 3];
    // 'Exif' or PNG 'eXIf'
    if (
      (a === 0x45 && b === 0x78 && c === 0x69 && d === 0x66) ||
      (a === 0x65 && b === 0x58 && c === 0x49 && d === 0x66)
    ) {
      return true;
    }
  }
  return false;
}

export function validatePhotoUpload(existingCount: number, bytes: Uint8Array): void {
  if (existingCount >= MAX_PHOTOS_PER_TRIP) {
    throw new SnaptripError(
      'VALIDATION',
      `You can upload at most ${MAX_PHOTOS_PER_TRIP} photos per trip.`,
    );
  }
  if (bytes.length > MAX_PHOTO_BYTES) {
    throw new SnaptripError('VALIDATION', 'Photos must be 10 MB or smaller.');
  }
  if (!detectPhotoMimeType(bytes)) {
    throw new SnaptripError('VALIDATION', 'Please upload a PNG, JPEG, or WebP photo.');
  }
}
