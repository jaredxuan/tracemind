import { useEffect, useRef } from 'react';
import {
  pageToScreen,
  resolveStrokeDisplayColor,
  type ThemeMode,
  type ViewportState,
} from '../core/canvas/index.ts';
import type { TraceAnchorItem, TracePathStep } from '../core/ai/index.ts';
import { mapPointToGridCell } from '../core/vision/index.ts';
import type { AiSpatialOffset } from '../store/traceStoreHelpers.ts';

const LOUPE_SIZE_PX = 148;
const LOUPE_ZOOM = 2.2;

export interface TraceMagnifierLoupeProps {
  readonly anchor: TraceAnchorItem;
  readonly anchorOffset?: AiSpatialOffset | undefined;
  readonly viewport: ViewportState;
  readonly viewportSize: { readonly width: number; readonly height: number };
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly theme: ThemeMode;
  readonly vectorPaths?: readonly TracePathStep[];
  readonly vectorOffset?: AiSpatialOffset | undefined;
  readonly vectorVisible?: boolean;
  readonly defaultColor: string;
}

/**
 * Optical 2.2x magnifier loupe sampling directly from the live canvas background and
 * stroke layers around the hovered/pinned spatial callout anchor.
 */
export function TraceMagnifierLoupe({
  anchor,
  anchorOffset,
  viewport,
  viewportSize,
  pageWidth,
  pageHeight,
  theme,
  vectorPaths = [],
  vectorOffset,
  vectorVisible = false,
  defaultColor,
}: TraceMagnifierLoupeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const resolvedX = anchor.x + (anchorOffset?.dx ?? 0);
  const resolvedY = anchor.y + (anchorOffset?.dy ?? 0);
  const screenPt = pageToScreen(resolvedX, resolvedY, viewport);
  const gridCell = mapPointToGridCell(resolvedX, resolvedY, pageWidth, pageHeight);

  // Position cleanly away from right control drawer and edge boundaries
  const preferLeft = screenPt.x > viewportSize.width * 0.56;
  const rawLeft = preferLeft ? screenPt.x - LOUPE_SIZE_PX - 38 : screenPt.x + 38;
  const rawTop = screenPt.y - LOUPE_SIZE_PX / 2;
  const clampedLeft = Math.max(
    14,
    Math.min(Math.max(14, viewportSize.width - LOUPE_SIZE_PX - 14), rawLeft),
  );
  const clampedTop = Math.max(
    58,
    Math.min(Math.max(58, viewportSize.height - LOUPE_SIZE_PX - 86), rawTop),
  );

  useEffect(() => {
    const loupeCanvas = canvasRef.current;
    if (!loupeCanvas || typeof document === 'undefined') return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = loupeCanvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetPx = Math.round(LOUPE_SIZE_PX * dpr);
    if (loupeCanvas.width !== targetPx || loupeCanvas.height !== targetPx) {
      loupeCanvas.width = targetPx;
      loupeCanvas.height = targetPx;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, LOUPE_SIZE_PX, LOUPE_SIZE_PX);
    ctx.fillStyle = theme === 'dark' ? '#1e2126' : '#f9f5ec';
    ctx.fillRect(0, 0, LOUPE_SIZE_PX, LOUPE_SIZE_PX);

    const bgLayer = document.querySelector<HTMLCanvasElement>(
      '[data-testid="canvas-background-layer"]',
    );
    const inkLayer = document.querySelector<HTMLCanvasElement>(
      '[data-testid="canvas-committed-layer"]',
    );

    const drawSourceCanvas = (srcCanvas: HTMLCanvasElement | null) => {
      if (!srcCanvas || srcCanvas.width === 0 || srcCanvas.height === 0) return;
      const cssW = Math.max(1, srcCanvas.clientWidth || viewportSize.width);
      const cssH = Math.max(1, srcCanvas.clientHeight || viewportSize.height);
      const scaleToPhysicalX = srcCanvas.width / cssW;
      const scaleToPhysicalY = srcCanvas.height / cssH;

      const sampleSpanCss = LOUPE_SIZE_PX / LOUPE_ZOOM;
      const sx = (screenPt.x - sampleSpanCss / 2) * scaleToPhysicalX;
      const sy = (screenPt.y - sampleSpanCss / 2) * scaleToPhysicalY;
      const sw = sampleSpanCss * scaleToPhysicalX;
      const sh = sampleSpanCss * scaleToPhysicalY;

      ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, LOUPE_SIZE_PX, LOUPE_SIZE_PX);
    };

    drawSourceCanvas(bgLayer);
    drawSourceCanvas(inkLayer);

    // Optional zoomed overlay of precision vector layer inside loupe
    if (vectorVisible && vectorPaths.length > 0 && typeof Path2D !== 'undefined') {
      const vecDx = vectorOffset?.dx ?? 0;
      const vecDy = vectorOffset?.dy ?? 0;
      ctx.save();
      ctx.translate(LOUPE_SIZE_PX / 2, LOUPE_SIZE_PX / 2);
      ctx.scale(viewport.scale * LOUPE_ZOOM, viewport.scale * LOUPE_ZOOM);
      ctx.translate(-resolvedX + vecDx, -resolvedY + vecDy);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.5;
      for (const pathStep of vectorPaths) {
        ctx.strokeStyle = resolveStrokeDisplayColor(pathStep.color ?? defaultColor, theme);
        try {
          ctx.stroke(new Path2D(pathStep.d));
        } catch {
          // Ignore malformed vector
        }
      }
      ctx.restore();
    }

    // Crisp center crosshair aligned on anchor
    const half = LOUPE_SIZE_PX / 2;
    ctx.save();
    ctx.strokeStyle =
      theme === 'dark' ? 'rgba(244, 244, 245, 0.35)' : 'rgba(24, 24, 27, 0.28)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(half, 14);
    ctx.lineTo(half, LOUPE_SIZE_PX - 14);
    ctx.moveTo(14, half);
    ctx.lineTo(LOUPE_SIZE_PX - 14, half);
    ctx.stroke();
    ctx.restore();
  }, [
    defaultColor,
    resolvedX,
    resolvedY,
    screenPt.x,
    screenPt.y,
    theme,
    vectorOffset?.dx,
    vectorOffset?.dy,
    vectorPaths,
    vectorVisible,
    viewport.scale,
    viewportSize.height,
    viewportSize.width,
  ]);

  return (
    <div
      data-testid="trace-magnifier-loupe"
      style={{
        left: clampedLeft,
        top: clampedTop,
        width: LOUPE_SIZE_PX,
        height: LOUPE_SIZE_PX,
      }}
      className="pointer-events-none fixed z-20 rounded-full border-2 border-zinc-900/20 bg-white/95 shadow-2xl shadow-black/20 overflow-hidden dark:border-white/25 dark:bg-zinc-900/95 transition-[left,top] duration-150 ease-out"
    >
      <canvas
        ref={canvasRef}
        className="w-full h-full block"
      />

      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-zinc-900/80 text-white text-[10px] font-mono tracking-tight backdrop-blur-sm dark:bg-zinc-100/90 dark:text-zinc-900 whitespace-nowrap">
        {LOUPE_ZOOM}x · {gridCell}
      </div>
    </div>
  );
}
