import { computeStrokeBoundingBox } from '../canvas/eraser.ts';
import type { Stroke, StrokePoint } from '../canvas/types.ts';
import {
  sampleSvgReferencePaths,
  type SvgGeometryLike,
} from '../evaluation/traceScorer.ts';
import type { TraceLabelItem, TracePathStep } from './types.ts';

export interface ConvertTraceToStrokesOptions {
  readonly pageId: string;
  readonly tracePaths: readonly TracePathStep[];
  readonly traceLabels: readonly TraceLabelItem[];
  readonly snapshotWidth: number;
  readonly snapshotHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly preserveCoordinateScale?: boolean;
  readonly defaultColor: string;
  readonly createGeometryElement?: (d: string) => SvgGeometryLike | null;
}

export interface ClampedLabelPosition {
  readonly x: number;
  readonly y: number;
}

/**
 * Clamps text label anchor coordinates inside visible canvas margins identically in both
 * live TraceLayer rendering and committed canvas note strokes.
 */
export function clampTraceLabelCoordinates(
  x: number,
  y: number,
  canvasWidth: number,
  canvasHeight: number,
): ClampedLabelPosition {
  const padX = canvasWidth > 48 ? 24 : 0;
  const padY = canvasHeight > 40 ? 20 : 0;
  return {
    x: Math.max(padX, Math.min(canvasWidth - padX, x)),
    y: Math.max(padY, Math.min(canvasHeight - padY, y)),
  };
}

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

export function estimateTextLabelHalfExtents(
  text: string,
  fontSize: number,
): { readonly halfWidth: number; readonly halfHeight: number } {
  const halfHeight = Math.max(10, fontSize * 0.62);

  if (typeof document !== 'undefined') {
    if (cachedMeasureCtx === undefined) {
      try {
        cachedMeasureCtx = document.createElement('canvas').getContext('2d');
      } catch {
        cachedMeasureCtx = null;
      }
    }
    if (cachedMeasureCtx) {
      cachedMeasureCtx.font = `600 ${fontSize}px "Segoe Print", "KaiTi", "STKaiti", "PingFang SC", cursive, sans-serif`;
      const measuredWidth = cachedMeasureCtx.measureText(text).width;
      if (Number.isFinite(measuredWidth) && measuredWidth > 0) {
        return {
          halfWidth: Math.max(14, measuredWidth * 0.52),
          halfHeight,
        };
      }
    }
  }

  // Fallback CJK-aware glyph width estimate for headless Node environments
  let weightedUnits = 0;
  for (const ch of text) {
    weightedUnits += ch.charCodeAt(0) > 0x2e80 ? 1.02 : 0.62;
  }
  return {
    halfWidth: Math.max(14, weightedUnits * fontSize * 0.5),
    halfHeight,
  };
}

/**
 * Converts AI-generated SVG paths and text labels into first-class canvas `Stroke` records
 * so committed annotations persist in IndexedDB, support Undo/Redo, and can be erased.
 */
export function convertTraceToCanvasStrokes(
  options: ConvertTraceToStrokesOptions,
): Stroke[] {
  const safeSnapW = Math.max(1, options.snapshotWidth);
  const safeSnapH = Math.max(1, options.snapshotHeight);
  const targetW = options.viewportWidth > 0 ? options.viewportWidth : safeSnapW;
  const targetH = options.viewportHeight > 0 ? options.viewportHeight : safeSnapH;
  const scaleX = options.preserveCoordinateScale ? 1 : targetW / safeSnapW;
  const scaleY = options.preserveCoordinateScale ? 1 : targetH / safeSnapH;

  const baseTimestamp = Date.now();
  const committed: Stroke[] = [];
  let seq = 0;

  for (const step of options.tracePaths) {
    const sampled = sampleSvgReferencePaths(
      [step],
      5,
      options.createGeometryElement,
    );
    if (sampled.length === 0) {
      continue;
    }

    const strokePoints: StrokePoint[] = sampled.map((pt, idx) => ({
      x: pt.x * scaleX,
      y: pt.y * scaleY,
      pressure: 0.55,
      t: idx * 8,
    }));

    const size = 3.5;
    const color = step.color ?? options.defaultColor;
    committed.push({
      id: crypto.randomUUID(),
      pageId: options.pageId,
      points: strokePoints,
      style: {
        tool: 'pen',
        color,
        size,
        opacity: 1,
      },
      bbox: computeStrokeBoundingBox(strokePoints, size),
      createdAt: baseTimestamp + seq,
    });
    seq += 1;
  }

  for (const label of options.traceLabels) {
    const clamped = clampTraceLabelCoordinates(
      label.x * scaleX,
      label.y * scaleY,
      targetW,
      targetH,
    );
    const cx = clamped.x;
    const cy = clamped.y;
    const fontSize = Math.max(12, Math.round(label.fontSize * Math.min(scaleX, scaleY)));
    const { halfWidth, halfHeight } = estimateTextLabelHalfExtents(label.text, fontSize);

    const hitPoints: StrokePoint[] = [
      { x: cx - halfWidth, y: cy, pressure: 0.5, t: 0 },
      { x: cx + halfWidth, y: cy, pressure: 0.5, t: 8 },
    ];

    committed.push({
      id: crypto.randomUUID(),
      pageId: options.pageId,
      points: hitPoints,
      style: {
        tool: 'pen',
        color: label.color,
        size: Math.max(8, halfHeight),
        opacity: 1,
      },
      bbox: {
        minX: cx - halfWidth - 6,
        minY: cy - halfHeight - 4,
        maxX: cx + halfWidth + 6,
        maxY: cy + halfHeight + 4,
      },
      createdAt: baseTimestamp + seq,
      textAnnotation: {
        text: label.text,
        x: cx,
        y: cy,
        fontSize,
        color: label.color,
      },
    });
    seq += 1;
  }

  return committed;
}
