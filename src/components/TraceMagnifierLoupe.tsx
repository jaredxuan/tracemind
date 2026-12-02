import { useEffect, useRef } from 'react';
import {
  clampTraceLabelCoordinates,
  type TraceAnchorItem,
  type TraceLabelItem,
  type TracePathStep,
} from '../core/ai/index.ts';
import {
  pageToScreen,
  pickContrastingInkColor,
  resolveStrokeDisplayColor,
  type PageReferenceImage,
  type PaperBackground,
  type Stroke,
  type ThemeMode,
  type ViewportState,
} from '../core/canvas/index.ts';
import { mapPointToGridCell } from '../core/vision/index.ts';
import type { AiSpatialOffset } from '../store/traceStoreHelpers.ts';

const LOUPE_SIZE_PX = 148;
const LOUPE_ZOOM = 2.2;
const RIGHT_PANEL_CLEARANCE_PX = 382;

export interface TraceMagnifierLoupeProps {
  readonly anchor: TraceAnchorItem;
  readonly anchorOffset?: AiSpatialOffset | undefined;
  readonly anchorOffsets?: Readonly<Record<string, AiSpatialOffset>> | undefined;
  readonly viewport: ViewportState;
  readonly viewportSize: { readonly width: number; readonly height: number };
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly theme: ThemeMode;
  readonly strokes?: readonly Stroke[];
  readonly referenceImages?: readonly PageReferenceImage[];
  readonly paperBackground?: PaperBackground;
  readonly traceAnchors?: readonly TraceAnchorItem[];
  readonly traceLabels?: readonly TraceLabelItem[];
  readonly vectorPaths?: readonly TracePathStep[];
  readonly vectorOffset?: AiSpatialOffset | undefined;
  readonly vectorVisible?: boolean;
  readonly currentStepIndex?: number;
  readonly traceOpacity?: number;
  readonly defaultColor: string;
}

/**
 * Optical 2.2x magnifier loupe sampling live canvas layers plus zoomed AI anchors,
 * text labels, and construction vectors around the focused anchor.
 */
export function TraceMagnifierLoupe({
  anchor,
  anchorOffset,
  anchorOffsets,
  viewport,
  viewportSize,
  pageWidth,
  pageHeight,
  theme,
  strokes,
  referenceImages,
  paperBackground,
  traceAnchors = [],
  traceLabels = [],
  vectorPaths = [],
  vectorOffset,
  vectorVisible = false,
  currentStepIndex = Number.MAX_SAFE_INTEGER,
  traceOpacity = 92,
  defaultColor,
}: TraceMagnifierLoupeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const resolvedX = anchor.x + (anchorOffset?.dx ?? 0);
  const resolvedY = anchor.y + (anchorOffset?.dy ?? 0);
  const screenPt = pageToScreen(resolvedX, resolvedY, viewport);
  const gridCell = mapPointToGridCell(resolvedX, resolvedY, pageWidth, pageHeight);

  // Position left of the right-hand control panel whenever possible on medium/desktop screens
  const hasRightDrawerRoom = viewportSize.width >= 680;
  const maxRightEdge = hasRightDrawerRoom
    ? Math.max(14 + LOUPE_SIZE_PX, viewportSize.width - RIGHT_PANEL_CLEARANCE_PX)
    : viewportSize.width - 14;
  const preferLeft =
    screenPt.x + LOUPE_SIZE_PX + 44 > maxRightEdge || screenPt.x > viewportSize.width * 0.52;
  const rawLeft = preferLeft ? screenPt.x - LOUPE_SIZE_PX - 38 : screenPt.x + 38;
  const rawTop = screenPt.y - LOUPE_SIZE_PX / 2;
  const clampedLeft = Math.max(
    14,
    Math.min(Math.max(14, maxRightEdge - LOUPE_SIZE_PX), rawLeft),
  );
  const clampedTop = Math.max(
    58,
    Math.min(Math.max(58, viewportSize.height - LOUPE_SIZE_PX - 86), rawTop),
  );

  useEffect(() => {
    const loupeCanvas = canvasRef.current;
    if (!loupeCanvas || typeof document === 'undefined') return;

    const drawLoupeFrame = () => {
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

      const totalZoom = viewport.scale * LOUPE_ZOOM;
      const haloColor = theme === 'dark' ? '#1e2126' : '#f9f5ec';
      const overlayAlpha = Math.max(0.15, Math.min(1, traceOpacity / 100));

      // Draw zoomed AI vector construction paths & revealed traceLabels
      if (vectorVisible && (vectorPaths.length > 0 || traceLabels.length > 0)) {
        const vecDx = vectorOffset?.dx ?? 0;
        const vecDy = vectorOffset?.dy ?? 0;
        ctx.save();
        ctx.globalAlpha = overlayAlpha;
        ctx.translate(LOUPE_SIZE_PX / 2, LOUPE_SIZE_PX / 2);
        ctx.scale(totalZoom, totalZoom);
        ctx.translate(-resolvedX + vecDx, -resolvedY + vecDy);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2.5;
        if (typeof Path2D !== 'undefined') {
          for (const pathStep of vectorPaths) {
            ctx.strokeStyle = resolveStrokeDisplayColor(pathStep.color ?? defaultColor, theme);
            try {
              ctx.stroke(new Path2D(pathStep.d));
            } catch {
              // Ignore malformed vector
            }
          }
        }
        for (const label of traceLabels) {
          if (label.stepIndex > currentStepIndex) continue;
          const clamped = clampTraceLabelCoordinates(label.x, label.y, pageWidth, pageHeight);
          ctx.font = `600 ${label.fontSize}px "Inter", "PingFang SC", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = Math.max(3, Math.round(label.fontSize * 0.22));
          ctx.strokeStyle = haloColor;
          ctx.strokeText(label.text, clamped.x, clamped.y);
          ctx.fillStyle = resolveStrokeDisplayColor(label.color, theme);
          ctx.fillText(label.text, clamped.x, clamped.y);
        }
        ctx.restore();
      }

      // Draw miniature spotlight rings & numbered pins inside the magnifier loupe
      const pinsToDraw = traceAnchors.length > 0 ? traceAnchors : [anchor];
      ctx.save();
      ctx.translate(LOUPE_SIZE_PX / 2, LOUPE_SIZE_PX / 2);
      ctx.scale(totalZoom, totalZoom);
      ctx.translate(-resolvedX, -resolvedY);
      const pinRadiusPage = 10 / Math.max(0.4, totalZoom);
      for (const item of pinsToDraw) {
        const itemOff = item.id === anchor.id ? anchorOffset : anchorOffsets?.[item.id];
        const ax = item.x + (itemOff?.dx ?? 0);
        const ay = item.y + (itemOff?.dy ?? 0);
        const accent = resolveStrokeDisplayColor(item.color ?? defaultColor, theme);
        const numInk = pickContrastingInkColor(accent);
        const spotRadius = Math.max(20, Math.min(72, item.radius ?? 36));

        ctx.save();
        ctx.beginPath();
        ctx.arc(ax, ay, spotRadius, 0, Math.PI * 2);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.25 / Math.max(0.4, totalZoom);
        ctx.setLineDash([4 / Math.max(0.4, totalZoom), 4 / Math.max(0.4, totalZoom)]);
        ctx.globalAlpha = item.id === anchor.id ? 0.72 : 0.35;
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(ax, ay, pinRadiusPage, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.globalAlpha = item.id === anchor.id ? 0.96 : 0.72;
        ctx.fill();
        ctx.lineWidth = 1.5 / Math.max(0.4, totalZoom);
        ctx.strokeStyle = haloColor;
        ctx.stroke();
        ctx.font = `700 ${Math.round(11 / Math.max(0.4, totalZoom))}px "Inter", "PingFang SC", sans-serif`;
        ctx.fillStyle = numInk;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(item.number), ax, ay + 0.3 / Math.max(0.4, totalZoom));
        ctx.restore();
      }
      ctx.restore();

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
    };

    const rafId = window.requestAnimationFrame(drawLoupeFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    anchor,
    anchorOffset,
    anchorOffsets,
    currentStepIndex,
    defaultColor,
    pageHeight,
    pageWidth,
    paperBackground,
    referenceImages,
    resolvedX,
    resolvedY,
    screenPt.x,
    screenPt.y,
    strokes,
    theme,
    traceAnchors,
    traceLabels,
    traceOpacity,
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
      className="pointer-events-none fixed z-[35] rounded-full border-2 border-zinc-900/20 bg-white/95 shadow-2xl shadow-black/20 overflow-hidden dark:border-white/25 dark:bg-zinc-900/95 transition-[left,top] duration-150 ease-out"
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
