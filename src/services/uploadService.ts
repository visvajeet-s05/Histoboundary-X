import type { Slide, SupportedFormat } from '../types/research';
import { getApiBaseUrl } from './apiClient';

export const ACCEPTED_EXTENSIONS: Record<string, SupportedFormat> = {
  '.svs': 'SVS',
  '.tif': 'TIFF',
  '.tiff': 'TIFF',
  '.btf': 'BIGTIFF',
  '.ndpi': 'NDPI',
  '.dcm': 'DICOM',
  '.dicom': 'DICOM',
  '.png': 'PNG',
  '.jpg': 'JPEG',
  '.jpeg': 'JPEG',
};

export interface ValidatedSlideFile {
  file: File;
  format: SupportedFormat;
  extension: string;
  isBrowserPreviewable: boolean;
}

export function validateSlideFile(
  file: File,
  allowedFormats: SupportedFormat[]
): { valid: true; data: ValidatedSlideFile } | { valid: false; error: string } {
  const lower = file.name.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const extension = dotIdx >= 0 ? lower.slice(dotIdx) : '';
  const format = ACCEPTED_EXTENSIONS[extension];

  if (!format) {
    return {
      valid: false,
      error: `Unsupported extension "${extension || 'none'}". Accepted formats: ${allowedFormats.join(', ')}.`,
    };
  }
  if (!allowedFormats.includes(format)) {
    return {
      valid: false,
      error: `Format ${format} is not enabled by the connected backend.`,
    };
  }
  if (file.size === 0) {
    return {
      valid: false,
      error: 'Selected file is empty (0 bytes).',
    };
  }
  const maxClientPreviewBytes = 50 * 1024 * 1024 * 1024; // 50 GB safety guard
  if (file.size > maxClientPreviewBytes) {
    return {
      valid: false,
      error: 'File exceeds maximum upload limit (50 GB).',
    };
  }

  return {
    valid: true,
    data: {
      file,
      format,
      extension,
      isBrowserPreviewable: format === 'PNG' || format === 'JPEG',
    },
  };
}

export async function computeFileSha256(file: File): Promise<string | null> {
  // Only hash files <= 80 MB directly in browser to avoid stalling memory on multi-GB WSIs
  if (file.size > 80 * 1024 * 1024 || !window.crypto?.subtle) {
    return null;
  }
  try {
    const buffer = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

export function readImageDimensions(
  objectUrl: string
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = objectUrl;
  });
}

export interface UploadProgressCallbacks {
  onProgress: (pct: number) => void;
  signal?: AbortSignal;
}

/**
 * Uploads a slide via XHR to POST /api/slides/upload with real progress and abort support.
 */
export function uploadSlideToBackend(
  file: File,
  callbacks: UploadProgressCallbacks
): Promise<Slide> {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    return Promise.reject(new Error('No Python FastAPI backend configured.'));
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${baseUrl}/api/slides/upload`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        callbacks.onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as Slide);
        } catch {
          reject(new Error('Backend returned malformed JSON after slide upload.'));
        }
      } else {
        reject(new Error(`Upload failed (${xhr.status}): ${xhr.statusText || 'Server error'}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading slide to FastAPI backend.'));
    xhr.onabort = () => reject(new Error('Upload cancelled by user.'));

    if (callbacks.signal) {
      callbacks.signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }

    const formData = new FormData();
    formData.append('file', file);
    xhr.send(formData);
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIdx]}`;
}
