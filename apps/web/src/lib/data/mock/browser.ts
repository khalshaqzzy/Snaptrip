import type { SnaptripDataProvider } from '@snaptrip/shared';
import { setMediaResolver } from '../media.js';
import type { ProviderHooks } from '../provider.js';
import { MockBackend } from './backend.js';
import { detectPhotoMimeType, hasExifMetadata } from './photos.js';
import { bytesToBase64 } from './proofs.js';
import type { MockFlags, MockFlagsStore } from './state.js';

const STORAGE_KEY = 'snaptrip-mock-state';
const FLAGS_KEY = 'snaptrip-mock-flags';

function sessionFlags(): MockFlagsStore {
  return {
    read: (): MockFlags => {
      try {
        const raw = sessionStorage.getItem(FLAGS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        return parsed && typeof parsed === 'object' ? (parsed as MockFlags) : {};
      } catch {
        return {};
      }
    },
    write: (next: MockFlags) => {
      try {
        sessionStorage.setItem(FLAGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors in dev switches.
      }
    },
  };
}

/** Re-encodes uploaded photos via canvas to strip EXIF metadata and keep storage small. */
async function browserProcessPhoto(
  bytes: Uint8Array,
): Promise<{ dataUrl: string; hadMetadata: boolean }> {
  const mime = detectPhotoMimeType(bytes) ?? 'image/jpeg';
  const hadMetadata = hasExifMetadata(bytes);
  const fallback = `data:${mime};base64,${bytesToBase64(bytes)}`;
  if (typeof document === 'undefined' || typeof Blob === 'undefined') {
    return { dataUrl: fallback, hadMetadata };
  }
  try {
    const blob = new Blob(
      [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
      {
        type: mime,
      },
    );
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = url;
      });
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return { dataUrl: fallback, hadMetadata };
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return { dataUrl: canvas.toDataURL('image/webp', 0.82), hadMetadata };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return { dataUrl: fallback, hadMetadata };
  }
}

/** Finishes a mock sign-in after its full page redirect, then returns the provider. */
export function createBrowserMockProvider(hooks: ProviderHooks): SnaptripDataProvider {
  const backend = new MockBackend(
    {
      read: () => sessionStorage.getItem(STORAGE_KEY),
      write: (value) => sessionStorage.setItem(STORAGE_KEY, value),
    },
    {
      latencyMs: 180,
      flags: sessionFlags(),
      seedDemoTrips: true,
      processPhoto: browserProcessPhoto,
      ...hooks,
    },
  );
  setMediaResolver((url) => backend.resolveMedia(url));
  document.documentElement.dataset.provider = backend.sentinel;
  const state = new URL(location.href).searchParams.get('mock_oauth_state');
  if (state) history.replaceState(null, '', backend.completeSignIn(state).returnTo);
  return backend.createProvider();
}
