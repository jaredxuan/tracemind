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
  readonly defaultColor: string;
  readonly createGeometryElement?: (d: string) => SvgGeometryLike | null;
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
  const scaleX = options.viewportWidth > 0 ? options.viewportWidth / safeSnapW : 1;
  const scaleY = options.viewportHeight > 0 ? options.viewportHeight / safeSnapH : 1;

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
    const cx = label.x * scaleX;
    const cy = label.y * scaleY;
    const fontSize = Math.max(12, Math.round(label.fontSize * Math.min(scaleX, scaleY)));
    const halfWidth = Math.max(14, label.text.length * fontSize * 0.45);
    const halfHeight = Math.max(10, fontSize * 0.6);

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
