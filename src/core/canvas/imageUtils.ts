import type { PageReferenceImage } from './types.ts';

export const DEFAULT_IMAGE_MAX_DIMENSION = 2048;
export const DEFAULT_IMAGE_OPACITY = 0.95;

export interface FittedImageRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface NormalizedImportedImage {
  readonly dataUrl: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly name: string;
}

export interface DecodedDrawableImage {
  readonly image: CanvasImageSource;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly opacity: number;
}

const SUPPORTED_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)$/i;

/** Checks if a File or Blob represents an image we can import onto the canvas. */
export function isSupportedImageFile(file: Pick<File, 'type' | 'name'>): boolean {
  if (file.type && file.type.toLowerCase().startsWith('image/')) {
    return true;
  }
  return SUPPORTED_IMAGE_EXT_RE.test(file.name ?? '');
}

/** Extracts all valid image files from ClipboardEvent.clipboardData or DragEvent.dataTransfer. */
export function extractImageFilesFromDataTransfer(
  dt: DataTransfer | null | undefined,
): File[] {
  if (!dt) return [];
  const results: File[] = [];
  const seenKeys = new Set<string>();

  if (dt.items && dt.items.length > 0) {
    for (let i = 0; i < dt.items.length; i += 1) {
      const item = dt.items[i];
      if (!item || item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (file && isSupportedImageFile(file)) {
        const key = `${file.name}:${file.size}:${file.type}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          results.push(file);
        }
      }
    }
  }

  if (dt.files && dt.files.length > 0) {
    for (let i = 0; i < dt.files.length; i += 1) {
      const file = dt.files[i];
      if (file && isSupportedImageFile(file)) {
        const key = `${file.name}:${file.size}:${file.type}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          results.push(file);
        }
      }
    }
  }

  return results;
}

/**
 * Computes aspect-ratio-preserving placement inside the canonical drafting sheet.
 */
export function computeFittedImageRect(
  naturalWidth: number,
  naturalHeight: number,
  pageWidth: number,
  pageHeight: number,
  fillRatio = 0.84,
  staggerIndex = 0,
): FittedImageRect {
  const safeNatW = Math.max(1, naturalWidth);
  const safeNatH = Math.max(1, naturalHeight);
  const safePageW = Math.max(120, pageWidth);
  const safePageH = Math.max(120, pageHeight);
  const ratio = Math.max(0.1, Math.min(1, fillRatio));

  const maxW = safePageW * ratio;
  const maxH = safePageH * ratio;
  const scale = Math.min(maxW / safeNatW, maxH / safeNatH, 1.5);

  const width = Math.max(48, Math.round(safeNatW * scale));
  const height = Math.max(48, Math.round(safeNatH * scale));
  const staggerOffset = (staggerIndex % 4) * 20;

  const rawX = Math.round((safePageW - width) / 2 + staggerOffset);
  const rawY = Math.round((safePageH - height) / 2 + staggerOffset);

  const x = Math.max(8, Math.min(safePageW - Math.min(width, safePageW - 8) - 8, rawX));
  const y = Math.max(8, Math.min(safePageH - Math.min(height, safePageH - 8) - 8, rawY));

  return { x, y, width, height };
}

/** Ensures a dragged or resized screenshot stays reachable inside Canonical Page Space. */
export function clampImageRectToPage(
  rect: FittedImageRect,
  pageWidth: number,
  pageHeight: number,
): FittedImageRect {
  const safePageW = Math.max(120, pageWidth);
  const safePageH = Math.max(120, pageHeight);
  const width = Math.max(48, Math.min(safePageW * 1.5, Math.round(rect.width)));
  const height = Math.max(48, Math.min(safePageH * 1.5, Math.round(rect.height)));

  const minVisibleMargin = 32;
  const x = Math.max(
    minVisibleMargin - width,
    Math.min(safePageW - minVisibleMargin, Math.round(rect.x)),
  );
  const y = Math.max(
    minVisibleMargin - height,
    Math.min(safePageH - minVisibleMargin, Math.round(rect.y)),
  );

  return { x, y, width, height };
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('无法读取图片内容'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('读取图片文件失败'));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败，文件可能已损坏或格式不受支持'));
    img.src = src;
  });
}

/**
 * Decodes a File/Blob screenshot and downscales oversized dimensions (> 2048px)
 * so screenshots stay crisp yet lightweight in IndexedDB and VLM vision payloads.
 */
export async function normalizeImportedImageFile(
  file: File | Blob,
  options?: { readonly maxDimension?: number },
): Promise<NormalizedImportedImage> {
  const fileName =
    file instanceof File && file.name.trim()
      ? file.name.trim()
      : `截图-${new Date().toISOString().slice(11, 19).replaceAll(':', '')}.png`;
  const maxDim = options?.maxDimension ?? DEFAULT_IMAGE_MAX_DIMENSION;

  const rawDataUrl = await readBlobAsDataUrl(file);
  const img = await loadHtmlImage(rawDataUrl);

  const origW = Math.max(1, img.naturalWidth || img.width || 1);
  const origH = Math.max(1, img.naturalHeight || img.height || 1);
  const scale = Math.min(1, maxDim / Math.max(origW, origH));

  if (scale >= 0.999 && (file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/jpeg')) {
    return {
      dataUrl: rawDataUrl,
      naturalWidth: origW,
      naturalHeight: origH,
      name: fileName,
    };
  }

  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));
  const offscreen = document.createElement('canvas');
  offscreen.width = targetW;
  offscreen.height = targetH;
  const ctx = offscreen.getContext('2d');
  if (!ctx) {
    return {
      dataUrl: rawDataUrl,
      naturalWidth: origW,
      naturalHeight: origH,
      name: fileName,
    };
  }

  ctx.drawImage(img, 0, 0, targetW, targetH);
  const outputDataUrl = offscreen.toDataURL('image/png');
  return {
    dataUrl: outputDataUrl,
    naturalWidth: targetW,
    naturalHeight: targetH,
    name: fileName,
  };
}

const decodedHtmlImageCache = new Map<string, HTMLImageElement>();

/**
 * Returns a synchronous already-decoded HTMLImageElement if available in cache.
 */
export function getCachedDecodedImage(dataUrl: string): HTMLImageElement | null {
  const el = decodedHtmlImageCache.get(dataUrl);
  if (el && el.complete && el.naturalWidth > 0) {
    return el;
  }
  return null;
}

/** Decodes an array of PageReferenceImage objects into draw-ready HTMLImageElements. */
export async function loadDecodedImagesForPage(
  images: readonly PageReferenceImage[] | undefined,
  cache?: Map<string, HTMLImageElement>,
): Promise<DecodedDrawableImage[]> {
  if (!images || images.length === 0 || typeof Image === 'undefined') {
    return [];
  }

  const ordered: Array<DecodedDrawableImage | null> = new Array(images.length).fill(null);
  await Promise.all(
    images.map(async (item, index) => {
      try {
        let el = cache?.get(item.dataUrl) ?? decodedHtmlImageCache.get(item.dataUrl);
        if (!el || !el.complete || el.naturalWidth === 0) {
          el = await loadHtmlImage(item.dataUrl);
        }
        cache?.set(item.dataUrl, el);
        decodedHtmlImageCache.set(item.dataUrl, el);
        ordered[index] = {
          image: el,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          opacity: Math.max(0.05, Math.min(1, item.opacity)),
        };
      } catch {
        // Ignore broken image entries without crashing page rendering or export
      }
    }),
  );

  return ordered.filter((entry): entry is DecodedDrawableImage => entry !== null);
}

/** Draws decoded reference images cleanly onto a 2D canvas in Canonical Page Space. */
export function drawDecodedImagesToContext(
  ctx: CanvasRenderingContext2D,
  images: readonly DecodedDrawableImage[],
): void {
  if (images.length === 0) return;
  for (const item of images) {
    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, item.opacity));
    ctx.drawImage(item.image, item.x, item.y, item.width, item.height);
    ctx.restore();
  }
}
