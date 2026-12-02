import type { TracePathStep } from '../ai/types.ts';
import { GRID_COLUMN_LABELS } from '../vision/gridSnapshot.ts';
import { mapPointToGridCell } from '../vision/strokeSummary.ts';
import { createHeadlessSvgGeometry } from './headlessSvgGeometry.ts';
import {
  buildSvgPathFromPoints,
  sampleSvgReferencePaths,
  type DeviatedSegment,
  type ReferenceSamplePoint,
  type SvgGeometryLike,
} from './traceScorer.ts';

export function parseCellCoord(cell: string): { col: number; row: number } | null {
  if (cell.length < 2) {
    return null;
  }
  const colChar = cell[0]!.toUpperCase();
  const col = GRID_COLUMN_LABELS.indexOf(colChar as (typeof GRID_COLUMN_LABELS)[number]);
  const rowNum = Number(cell.slice(1));
  if (col < 0 || !Number.isFinite(rowNum) || rowNum < 1) {
    return null;
  }
  return { col, row: rowNum - 1 };
}

export function areCellsNearby(
  cellA: string,
  cellB: string,
  maxGridDistance = 1,
): boolean {
  const a = parseCellCoord(cellA);
  const b = parseCellCoord(cellB);
  if (!a || !b) {
    return false;
  }
  return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row)) <= maxGridDistance;
}

/**
 * Collects A1-J10 grid cells intersected by a given subset of SVG trace paths.
 */
export function mapTracePathsToGridCells(
  tracePaths: readonly TracePathStep[],
  canvasWidth = 1280,
  canvasHeight = 720,
  scaleX = 1,
  scaleY = 1,
  createGeometryElement: (d: string) => SvgGeometryLike | null = createHeadlessSvgGeometry,
): Set<string> {
  const cells = new Set<string>();
  const samples = sampleSvgReferencePaths(tracePaths, 12, createGeometryElement);
  const safeScaleX = scaleX > 0 ? scaleX : 1;
  const safeScaleY = scaleY > 0 ? scaleY : 1;

  for (const pt of samples) {
    const cssX = pt.x / safeScaleX;
    const cssY = pt.y / safeScaleY;
    cells.add(mapPointToGridCell(cssX, cssY, canvasWidth, canvasHeight));
  }
  return cells;
}

/**
 * Computes unsigned cosine similarity (|cos θ|) between a user stroke's local
 * tangent vectors and the nearest tangent along candidate reference samples.
 */
export function computeStrokeDirectionAlignment(
  userPoints: readonly { readonly x: number; readonly y: number }[],
  referencePoints: readonly ReferenceSamplePoint[],
): number | null {
  if (userPoints.length < 2 || referencePoints.length < 2) {
    return null;
  }

  const first = userPoints[0]!;
  const last = userPoints[userPoints.length - 1]!;
  const span = Math.hypot(last.x - first.x, last.y - first.y);
  if (span < 10) {
    // Dot / short anchor mark has no meaningful directional constraint
    return 1;
  }

  let alignmentSum = 0;
  let weightSum = 0;

  for (let i = 1; i < userPoints.length; i += 1) {
    const prev = userPoints[i - 1]!;
    const curr = userPoints[i]!;
    const udx = curr.x - prev.x;
    const udy = curr.y - prev.y;
    const uLen = Math.hypot(udx, udy);
    if (uLen < 1e-4) {
      continue;
    }

    const midX = (prev.x + curr.x) * 0.5;
    const midY = (prev.y + curr.y) * 0.5;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    for (let r = 0; r < referencePoints.length; r += 1) {
      const rp = referencePoints[r]!;
      const dSq = (rp.x - midX) ** 2 + (rp.y - midY) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = r;
      }
    }

    const refPt = referencePoints[bestIdx]!;
    const prevRef = referencePoints[bestIdx - 1];
    const nextRef = referencePoints[bestIdx + 1];
    let rdx = 0;
    let rdy = 0;

    if (
      prevRef &&
      prevRef.pathId === refPt.pathId &&
      nextRef &&
      nextRef.pathId === refPt.pathId
    ) {
      rdx = nextRef.x - prevRef.x;
      rdy = nextRef.y - prevRef.y;
    } else if (nextRef && nextRef.pathId === refPt.pathId) {
      rdx = nextRef.x - refPt.x;
      rdy = nextRef.y - refPt.y;
    } else if (prevRef && prevRef.pathId === refPt.pathId) {
      rdx = refPt.x - prevRef.x;
      rdy = refPt.y - prevRef.y;
    }

    const rLen = Math.hypot(rdx, rdy);
    if (rLen < 1e-4) {
      continue;
    }

    const absCos = Math.abs((udx * rdx + udy * rdy) / (uLen * rLen));
    alignmentSum += absCos * uLen;
    weightSum += uLen;
  }

  return weightSum > 0 ? alignmentSum / weightSum : null;
}

/**
 * Extracts the nearest corrective sub-segment from AI reference sample points
 * for a single deviated user segment so Micro-Drill plays a 0.5x localized loop.
 */
export function extractReferenceSliceForDeviation(
  deviatedSegment: DeviatedSegment,
  referencePoints: readonly ReferenceSamplePoint[],
  marginPoints = 4,
): string {
  if (deviatedSegment.points.length === 0 || referencePoints.length === 0) {
    return deviatedSegment.pathD;
  }

  const byPath = new Map<string, ReferenceSamplePoint[]>();
  for (const pt of referencePoints) {
    const bucket = byPath.get(pt.pathId);
    if (bucket) {
      bucket.push(pt);
    } else {
      byPath.set(pt.pathId, [pt]);
    }
  }

  let bestPathPts: ReferenceSamplePoint[] = [];
  let bestMeanDistSq = Infinity;

  for (const pathPts of byPath.values()) {
    let distSum = 0;
    for (const uPt of deviatedSegment.points) {
      let minD = Infinity;
      for (const rPt of pathPts) {
        const dSq = (uPt.x - rPt.x) ** 2 + (uPt.y - rPt.y) ** 2;
        if (dSq < minD) {
          minD = dSq;
        }
      }
      distSum += minD;
    }
    const meanDistSq = distSum / deviatedSegment.points.length;
    if (meanDistSq < bestMeanDistSq) {
      bestMeanDistSq = meanDistSq;
      bestPathPts = pathPts;
    }
  }

  if (bestPathPts.length < 2) {
    return deviatedSegment.pathD;
  }

  let minIdx = bestPathPts.length - 1;
  let maxIdx = 0;

  for (const uPt of deviatedSegment.points) {
    let closestIdx = 0;
    let closestDistSq = Infinity;
    for (let i = 0; i < bestPathPts.length; i += 1) {
      const rPt = bestPathPts[i]!;
      const dSq = (uPt.x - rPt.x) ** 2 + (uPt.y - rPt.y) ** 2;
      if (dSq < closestDistSq) {
        closestDistSq = dSq;
        closestIdx = i;
      }
    }
    if (closestIdx < minIdx) {
      minIdx = closestIdx;
    }
    if (closestIdx > maxIdx) {
      maxIdx = closestIdx;
    }
  }

  const startIdx = Math.max(0, minIdx - marginPoints);
  const endIdx = Math.min(bestPathPts.length - 1, maxIdx + marginPoints);
  const paddedStart = Math.max(0, startIdx === endIdx ? startIdx - 1 : startIdx);
  const paddedEnd = Math.min(bestPathPts.length - 1, startIdx === endIdx ? endIdx + 1 : endIdx);

  const slicePoints = bestPathPts.slice(paddedStart, paddedEnd + 1);
  if (slicePoints.length < 2) {
    return deviatedSegment.pathD;
  }

  return buildSvgPathFromPoints(slicePoints);
}
