export interface ImageOptimizeOptions {
  maxDimension?: number;
  quality?: number;
  minBytesToOptimize?: number;
}

const DEFAULT_MAX_DIMENSION = 1600;
const DEFAULT_QUALITY = 0.82;
const DEFAULT_MIN_BYTES = 300 * 1024; // 300KB 이하는 원본 유지
const OPTIMIZABLE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function replaceFileExtension(name: string, mimeType: string): string {
  const ext = mimeType === 'image/webp' ? '.webp' : mimeType === 'image/jpeg' ? '.jpg' : '.png';
  const base = name.replace(/\.[a-z0-9]+$/i, '');
  return `${base || 'attachment'}${ext}`;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number; resized: boolean } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 0, height: 0, resized: false };
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width: Math.round(width), height: Math.round(height), resized: false };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

function loadImageBitmap(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  return new Promise((resolve, reject) => {
    if (typeof URL === 'undefined' || typeof Image === 'undefined') {
      reject(new Error('Browser image APIs unavailable'));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        close: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Optimizes large receipt/attachment images in the browser before upload.
 * - Preserves PDFs, animated GIFs, and images already <= 300KB untouched.
 * - Resizes down to max 1600px on the longest edge and re-encodes to WebP (or JPEG fallback).
 * - Always falls back safely to the original File if optimization fails or saves < 5%.
 */
export async function optimizeAttachmentImage(
  file: File,
  options: ImageOptimizeOptions = {},
): Promise<File> {
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options.quality ?? DEFAULT_QUALITY;
  const minBytes = options.minBytesToOptimize ?? DEFAULT_MIN_BYTES;

  if (
    !file ||
    !OPTIMIZABLE_MIME_TYPES.has(file.type) ||
    file.size <= minBytes ||
    typeof document === 'undefined'
  ) {
    return file;
  }

  let decoded: Awaited<ReturnType<typeof loadImageBitmap>> | null = null;
  try {
    decoded = await loadImageBitmap(file);
    const scaled = computeScaledDimensions(decoded.width, decoded.height, maxDimension);
    if (!scaled.width || !scaled.height) return file;

    const canvas = document.createElement('canvas');
    canvas.width = scaled.width;
    canvas.height = scaled.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    // White background prevents black transparency artifacts if JPEG fallback is used
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, scaled.width, scaled.height);
    decoded.draw(ctx, scaled.width, scaled.height);

    // Prefer WebP; fall back to JPEG if browser lacks WebP canvas encoder
    let blob = await canvasToBlob(canvas, 'image/webp', quality);
    let targetType = 'image/webp';
    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', quality);
      targetType = 'image/jpeg';
    }
    if (!blob || !blob.size) return file;

    // Only replace original when meaningfully smaller (>= 5% savings)
    if (blob.size >= file.size * 0.95) {
      return file;
    }

    const nextName = replaceFileExtension(file.name, targetType);
    return new File([blob], nextName, {
      type: targetType,
      lastModified: file.lastModified || Date.now(),
    });
  } catch {
    return file;
  } finally {
    decoded?.close();
  }
}
