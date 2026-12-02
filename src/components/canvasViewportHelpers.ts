import type { MutableRefObject } from 'react';
import {
  drawLiveStrokeToContext,
  drawMarqueeSelectionRect,
  drawPaperBackground,
  drawShapeObjectToContext,
  type BoundingBox,
  type CanvasShapeData,
  type PageReferenceImage,
  type PaperBackground,
  type StrokePoint,
  type StrokeStyle,
  type ThemeMode,
  type ViewportState,
} from '../core/canvas/index.ts';
import { computeGridMetrics, drawReferenceRulerGrid } from '../core/vision/index.ts';

/** Updates brush cursor DOM node position directly via transform without triggering React re-renders. */
export function updateCursorDomTransform(
  cursorElRef: MutableRefObject<HTMLDivElement | null>,
  x: number,
  y: number,
  visible: boolean,
): void {
  const el = cursorElRef.current;
  if (!el) return;
  if (!visible) {
    el.style.opacity = '0';
    return;
  }
  el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  el.style.opacity = '1';
}

export function syncCanvasResolution(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
): CanvasRenderingContext2D | null {
  const targetWidth = Math.max(1, Math.floor(width * dpr));
  const targetHeight = Math.max(1, Math.floor(height * dpr));

  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

export function applyPageCanvasTransform(
  ctx: CanvasRenderingContext2D,
  pageWidth: number,
  pageHeight: number,
  dpr: number,
  viewport: ViewportState,
): void {
  ctx.setTransform(
    dpr * viewport.scale,
    0,
    0,
    dpr * viewport.scale,
    viewport.offsetX * dpr,
    viewport.offsetY * dpr,
  );
  ctx.beginPath();
  ctx.rect(0, 0, pageWidth, pageHeight);
  ctx.clip();
}

export interface BackgroundLayerRenderOptions {
  readonly ctx: CanvasRenderingContext2D;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly dpr: number;
  readonly viewport: ViewportState;
  readonly theme: ThemeMode;
  readonly paperBackground: PaperBackground;
  readonly referenceImages: readonly PageReferenceImage[] | undefined;
  readonly decodedCache: ReadonlyMap<string, HTMLImageElement>;
  readonly showReferenceGrid: boolean;
}

/**
 * Renders the drafting desk frame, canonical paper sheet background,
 * imported reference screenshot images, and optional 10x10 A1-J10 ruler grid.
 */
export function renderBackgroundSheetLayer({
  ctx,
  viewportWidth,
  viewportHeight,
  pageWidth,
  pageHeight,
  dpr,
  viewport,
  theme,
  paperBackground,
  referenceImages,
  decodedCache,
  showReferenceGrid,
}: BackgroundLayerRenderOptions): void {
  ctx.clearRect(0, 0, viewportWidth, viewportHeight);
  const matchesViewportSize =
    Math.abs(pageWidth - viewportWidth) < 1 && Math.abs(pageHeight - viewportHeight) < 1;
  const isAtIdentity =
    matchesViewportSize &&
    Math.abs(viewport.scale - 1) < 1e-4 &&
    Math.abs(viewport.offsetX) < 0.5 &&
    Math.abs(viewport.offsetY) < 0.5;

  if (!isAtIdentity) {
    ctx.fillStyle = theme === 'dark' ? '#15171a' : '#eae5dc';
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);

    const sheetW = pageWidth * viewport.scale;
    const sheetH = pageHeight * viewport.scale;
    ctx.save();
    ctx.shadowColor =
      theme === 'dark' ? 'rgba(0, 0, 0, 0.5)' : 'rgba(24, 24, 27, 0.08)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = theme === 'dark' ? '#1e2126' : '#f9f5ec';
    ctx.fillRect(viewport.offsetX, viewport.offsetY, sheetW, sheetH);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle =
      theme === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(24, 24, 27, 0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(viewport.offsetX) + 0.5,
      Math.round(viewport.offsetY) + 0.5,
      Math.round(sheetW),
      Math.round(sheetH),
    );
    ctx.restore();
  }

  ctx.save();
  applyPageCanvasTransform(ctx, pageWidth, pageHeight, dpr, viewport);
  drawPaperBackground(ctx, pageWidth, pageHeight, paperBackground, theme);

  if (referenceImages && referenceImages.length > 0) {
    for (const img of referenceImages) {
      const el = decodedCache.get(img.dataUrl);
      if (el && el.complete && el.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.05, Math.min(1, img.opacity));
        ctx.drawImage(el, img.x, img.y, img.width, img.height);
        ctx.restore();
      }
    }
  }

  if (showReferenceGrid) {
    const metrics = computeGridMetrics(pageWidth, pageHeight);
    drawReferenceRulerGrid(ctx, metrics, theme, { transparentBackground: true });
  }
  ctx.restore();
}

export interface LiveOverlayRenderOptions {
  readonly ctx: CanvasRenderingContext2D;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly dpr: number;
  readonly viewport: ViewportState;
  readonly theme: ThemeMode;
  readonly strokePoints?: readonly StrokePoint[];
  readonly strokeStyle: StrokeStyle;
  readonly liveShape?: CanvasShapeData | null;
  readonly liveShapeStyle?: StrokeStyle | null;
  readonly marqueeBox?: BoundingBox | null;
}

export function renderLiveOverlayLayer({
  ctx,
  viewportWidth,
  viewportHeight,
  pageWidth,
  pageHeight,
  dpr,
  viewport,
  theme,
  strokePoints,
  strokeStyle,
  liveShape,
  liveShapeStyle,
  marqueeBox,
}: LiveOverlayRenderOptions): void {
  ctx.clearRect(0, 0, viewportWidth, viewportHeight);
  ctx.save();
  applyPageCanvasTransform(ctx, pageWidth, pageHeight, dpr, viewport);

  if (liveShape && liveShapeStyle) {
    drawShapeObjectToContext(ctx, liveShape, liveShapeStyle, theme);
  } else if (strokePoints && strokePoints.length > 0) {
    drawLiveStrokeToContext(ctx, strokePoints, strokeStyle, theme);
  }

  if (marqueeBox) {
    drawMarqueeSelectionRect(ctx, marqueeBox, theme);
  }

  ctx.restore();
}
