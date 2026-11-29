import { computeBalancedTier } from '../ai/responseParser.ts';
import type {
  GuidanceMode,
  SocraticTier,
  TraceLabelItem,
  TracePathStep,
} from '../ai/types.ts';
import type { Point, Stroke } from '../canvas/types.ts';
import type { CompiledTelemetryDigest } from '../telemetry/processTracker.ts';
import { GRID_COLUMN_LABELS } from '../vision/gridSnapshot.ts';
import { mapPointToGridCell } from '../vision/strokeSummary.ts';
import {
  buildSvgPathFromPoints,
  evaluateSampledPointSets,
  resampleUserStrokes,
  sampleSvgReferencePaths,
  type DeviatedSegment,
  type ReferenceSamplePoint,
  type SvgGeometryLike,
  type TraceEvaluationOptions,
} from './traceScorer.ts';

export type AdaptiveFeedbackTone = 'restraint' | 'escalate' | 'micro_drill' | 'complete' | 'info';

export type AdaptiveTriggerReason =
  | 'stroke-aligned'
  | 'repeated-deviation'
  | 'friction-hotzone'
  | 'manual-escalate'
  | 'manual-step-change'
  | 'micro-drill'
  | 'mild-deviation';

export interface AdaptiveFeedback {
  readonly id: string;
  readonly tone: AdaptiveFeedbackTone;
  readonly title: string;
  readonly message: string;
  readonly triggerReason: AdaptiveTriggerReason;
  readonly timestamp: number;
}

export interface TierEscalationRecord {
  readonly from: SocraticTier;
  readonly to: SocraticTier;
  readonly reason: 'repeated-deviation' | 'friction-hotzone' | 'manual';
  readonly timestamp: number;
}

export interface AdaptiveControllerState {
  readonly guidanceMode: GuidanceMode;
  readonly unlockedTier: SocraticTier;
  readonly consecutiveDeviations: number;
  readonly lastEvaluatedStrokeId: string | null;
  readonly lastLocalFitScore: number | null;
  readonly hotZoneCountSnapshot: Readonly<Record<string, number>>;
  readonly activeFeedback: AdaptiveFeedback | null;
  readonly microDrillActive: boolean;
  readonly microDrillSegmentId: string | null;
  readonly microDrillPathD: string | null;
  readonly escalationHistory: readonly TierEscalationRecord[];
}

export interface TraceScanDisplaySlice {
  readonly visiblePaths: readonly TracePathStep[];
  readonly visibleLabels: readonly TraceLabelItem[];
  readonly visibleStepCount: number;
  readonly unlockedTier: SocraticTier;
  readonly hiddenPathCount: number;
  readonly hasMoreTiers: boolean;
  readonly nextAvailableTier: SocraticTier | null;
  readonly currentTierHint: string | null;
  readonly tierHints: Readonly<Record<SocraticTier, string | null>>;
}

export interface AdaptiveEvaluationOptions extends TraceEvaluationOptions {
  /** Minimum single-stroke precision score (0..100) to treat as aligned (default: 62). */
  readonly alignScoreThreshold?: number;
  /** Minimum directional |cos| alignment (0..1) for non-trivial strokes (default: 0.55). */
  readonly minDirectionCosine?: number;
  /** Consecutive off-track strokes required to auto-unlock the next tier (default: 2). */
  readonly consecutiveEscalateThreshold?: number;
  /** Canvas logical width in px for mapping guidance paths to A1-J10 cells (default: 1280). */
  readonly canvasWidth?: number;
  /** Canvas logical height in px for mapping guidance paths to A1-J10 cells (default: 720). */
  readonly canvasHeight?: number;
  /** Clock timestamp for deterministic test assertions. */
  readonly now?: number;
}

export interface AdaptiveStepEvaluationResult {
  readonly nextState: AdaptiveControllerState;
  readonly aligned: boolean;
  readonly didEscalate: boolean;
  readonly localPrecisionScore: number | null;
  readonly directionCosine: number | null;
}

const DEFAULT_ALIGN_SCORE_THRESHOLD = 62;
const DEFAULT_MIN_DIRECTION_COSINE = 0.55;
const DEFAULT_CONSECUTIVE_ESCALATE_THRESHOLD = 2;

export function createInitialAdaptiveState(
  guidanceMode: GuidanceMode = 'standard',
  hotZoneCountSnapshot: Readonly<Record<string, number>> = {},
): AdaptiveControllerState {
  return {
    guidanceMode,
    unlockedTier: guidanceMode === 'socratic' ? 1 : 3,
    consecutiveDeviations: 0,
    lastEvaluatedStrokeId: null,
    lastLocalFitScore: null,
    hotZoneCountSnapshot,
    activeFeedback: null,
    microDrillActive: false,
    microDrillSegmentId: null,
    microDrillPathD: null,
    escalationHistory: [],
  };
}

/**
 * Pure TypeScript SVG path polyline sampler used automatically when running in
 * headless environments (`typeof document === 'undefined'`, e.g. Vitest unit tests),
 * while browser execution uses native SVGGeometryElement via `traceScorer.ts`.
 */
export function createHeadlessSvgGeometry(d: string): SvgGeometryLike | null {
  if (typeof document !== 'undefined') {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    el.setAttribute('d', d);
    return el;
  }

  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  if (!tokens || tokens.length === 0) {
    return null;
  }

  const polyline: Point[] = [];
  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;

  const nextNum = (): number => {
    const raw = tokens[idx];
    idx += 1;
    return raw !== undefined ? Number(raw) : NaN;
  };

  while (idx < tokens.length) {
    const tk = tokens[idx]!;
    if (/^[a-zA-Z]$/.test(tk)) {
      cmd = tk;
      idx += 1;
      if (cmd === 'Z' || cmd === 'z') {
        cx = startX;
        cy = startY;
        polyline.push({ x: cx, y: cy });
        continue;
      }
    }

    if (!cmd) {
      break;
    }

    switch (cmd) {
      case 'M': {
        const x = nextNum();
        const y = nextNum();
        if (!Number.isFinite(x) || !Number.isFinite(y)) break;
        cx = x;
        cy = y;
        startX = x;
        startY = y;
        polyline.push({ x: cx, y: cy });
        cmd = 'L';
        break;
      }
      case 'm': {
        const dx = nextNum();
        const dy = nextNum();
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) break;
        cx += dx;
        cy += dy;
        startX = cx;
        startY = cy;
        polyline.push({ x: cx, y: cy });
        cmd = 'l';
        break;
      }
      case 'L': {
        const x = nextNum();
        const y = nextNum();
        if (!Number.isFinite(x) || !Number.isFinite(y)) break;
        cx = x;
        cy = y;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'l': {
        const dx = nextNum();
        const dy = nextNum();
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) break;
        cx += dx;
        cy += dy;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'H': {
        const x = nextNum();
        if (!Number.isFinite(x)) break;
        cx = x;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'h': {
        const dx = nextNum();
        if (!Number.isFinite(dx)) break;
        cx += dx;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'V': {
        const y = nextNum();
        if (!Number.isFinite(y)) break;
        cy = y;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'v': {
        const dy = nextNum();
        if (!Number.isFinite(dy)) break;
        cy += dy;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'Q':
      case 'q': {
        const isRel = cmd === 'q';
        const qx = nextNum() + (isRel ? cx : 0);
        const qy = nextNum() + (isRel ? cy : 0);
        const x = nextNum() + (isRel ? cx : 0);
        const y = nextNum() + (isRel ? cy : 0);
        if ([qx, qy, x, y].some((v) => !Number.isFinite(v))) break;
        const p0x = cx;
        const p0y = cy;
        for (let s = 1; s <= 12; s += 1) {
          const t = s / 12;
          const inv = 1 - t;
          polyline.push({
            x: inv * inv * p0x + 2 * inv * t * qx + t * t * x,
            y: inv * inv * p0y + 2 * inv * t * qy + t * t * y,
          });
        }
        cx = x;
        cy = y;
        break;
      }
      case 'C':
      case 'c': {
        const isRel = cmd === 'c';
        const c1x = nextNum() + (isRel ? cx : 0);
        const c1y = nextNum() + (isRel ? cy : 0);
        const c2x = nextNum() + (isRel ? cx : 0);
        const c2y = nextNum() + (isRel ? cy : 0);
        const x = nextNum() + (isRel ? cx : 0);
        const y = nextNum() + (isRel ? cy : 0);
        if ([c1x, c1y, c2x, c2y, x, y].some((v) => !Number.isFinite(v))) break;
        const p0x = cx;
        const p0y = cy;
        for (let s = 1; s <= 16; s += 1) {
          const t = s / 16;
          const inv = 1 - t;
          polyline.push({
            x:
              inv * inv * inv * p0x +
              3 * inv * inv * t * c1x +
              3 * inv * t * t * c2x +
              t * t * t * x,
            y:
              inv * inv * inv * p0y +
              3 * inv * inv * t * c1y +
              3 * inv * t * t * c2y +
              t * t * t * y,
          });
        }
        cx = x;
        cy = y;
        break;
      }
      default: {
        idx += 1;
        break;
      }
    }
  }

  if (polyline.length < 2) {
    return null;
  }

  const cumulativeLengths: number[] = [0];
  let total = 0;
  for (let i = 1; i < polyline.length; i += 1) {
    total += Math.hypot(polyline[i]!.x - polyline[i - 1]!.x, polyline[i]!.y - polyline[i - 1]!.y);
    cumulativeLengths.push(total);
  }
  if (total <= 0) {
    return null;
  }

  return {
    getTotalLength: () => total,
    getPointAtLength: (distance: number) => {
      const clamped = Math.max(0, Math.min(total, distance));
      for (let i = 1; i < polyline.length; i += 1) {
        const prevLen = cumulativeLengths[i - 1]!;
        const nextLen = cumulativeLengths[i]!;
        if (clamped <= nextLen || i === polyline.length - 1) {
          const segLen = nextLen - prevLen;
          if (segLen <= 1e-6) {
            return polyline[i]!;
          }
          const t = (clamped - prevLen) / segLen;
          return {
            x: polyline[i - 1]!.x + (polyline[i]!.x - polyline[i - 1]!.x) * t,
            y: polyline[i - 1]!.y + (polyline[i]!.y - polyline[i - 1]!.y) * t,
          };
        }
      }
      return polyline[polyline.length - 1]!;
    },
  };
}

function getEffectivePathTier(
  step: TracePathStep,
  index: number,
  total: number,
): SocraticTier {
  return step.tier ?? computeBalancedTier(index, total);
}

function getEffectiveLabelTier(
  label: TraceLabelItem,
  tracePaths: readonly TracePathStep[],
  tailIndex: number,
  tailCount: number,
): SocraticTier {
  if (label.tier !== undefined) {
    return label.tier;
  }
  if (label.stepIndex < tracePaths.length) {
    return getEffectivePathTier(tracePaths[label.stepIndex]!, label.stepIndex, tracePaths.length);
  }
  return computeBalancedTier(Math.max(0, tailIndex), Math.max(1, tailCount));
}

/**
 * Filters a scan's tracePaths & traceLabels according to `guidanceMode` and `unlockedTier`.
 * In `'standard'` mode, all paths & labels are returned unchanged for 100% v1.0 parity.
 */
export function selectTraceForTier(
  tracePaths: readonly TracePathStep[],
  traceLabels: readonly TraceLabelItem[],
  unlockedTier: SocraticTier,
  guidanceMode: GuidanceMode,
): TraceScanDisplaySlice {
  const tierHintsMap: Record<SocraticTier, string | null> = {
    1: null,
    2: null,
    3: null,
  };

  const hintBuckets: Record<SocraticTier, string[]> = { 1: [], 2: [], 3: [] };
  tracePaths.forEach((step, idx) => {
    const t = getEffectivePathTier(step, idx, tracePaths.length);
    if (step.hint && step.hint.trim() && !hintBuckets[t].includes(step.hint.trim())) {
      hintBuckets[t].push(step.hint.trim());
    }
  });
  const tailLabelsAll = traceLabels.filter((lbl) => lbl.stepIndex >= tracePaths.length);
  traceLabels.forEach((lbl) => {
    const tailIdx = Math.max(0, tailLabelsAll.indexOf(lbl));
    const t = getEffectiveLabelTier(lbl, tracePaths, tailIdx, tailLabelsAll.length);
    if (lbl.hint && lbl.hint.trim() && !hintBuckets[t].includes(lbl.hint.trim())) {
      hintBuckets[t].push(lbl.hint.trim());
    }
  });
  ([1, 2, 3] as const).forEach((t) => {
    if (hintBuckets[t].length > 0) {
      tierHintsMap[t] = hintBuckets[t].slice(0, 2).join(' · ');
    }
  });

  if (guidanceMode === 'standard') {
    const maxTail = traceLabels.reduce((m, l) => Math.max(m, l.stepIndex + 1), 0);
    return {
      visiblePaths: tracePaths,
      visibleLabels: traceLabels,
      visibleStepCount: Math.max(tracePaths.length, maxTail),
      unlockedTier: 3,
      hiddenPathCount: 0,
      hasMoreTiers: false,
      nextAvailableTier: null,
      currentTierHint: null,
      tierHints: tierHintsMap,
    };
  }

  const originalToVisibleIdx = new Map<number, number>();
  const visiblePaths: TracePathStep[] = [];
  let hiddenPathCount = 0;
  let nextAvailableTier: SocraticTier | null = null;

  tracePaths.forEach((step, idx) => {
    const tier = getEffectivePathTier(step, idx, tracePaths.length);
    if (tier <= unlockedTier) {
      originalToVisibleIdx.set(idx, visiblePaths.length);
      visiblePaths.push({ ...step, tier });
    } else {
      hiddenPathCount += 1;
      if (nextAvailableTier === null || tier < nextAvailableTier) {
        nextAvailableTier = tier;
      }
    }
  });

  const visibleRawLabels = traceLabels.filter((lbl) => {
    const tailIdx = Math.max(0, tailLabelsAll.indexOf(lbl));
    const tier = getEffectiveLabelTier(lbl, tracePaths, tailIdx, tailLabelsAll.length);
    if (tier > unlockedTier) {
      if (nextAvailableTier === null || tier < nextAvailableTier) {
        nextAvailableTier = tier;
      }
      return false;
    }
    return true;
  });

  const basePostPath = visiblePaths.length;
  const visibleTailSteps = Array.from(
    new Set(
      visibleRawLabels
        .filter((lbl) => lbl.stepIndex >= tracePaths.length)
        .map((lbl) => lbl.stepIndex),
    ),
  ).sort((a, b) => a - b);

  const visibleLabels: TraceLabelItem[] = visibleRawLabels.map((lbl) => {
    if (lbl.stepIndex < tracePaths.length) {
      const mapped = originalToVisibleIdx.get(lbl.stepIndex);
      return {
        ...lbl,
        stepIndex: mapped ?? Math.max(0, visiblePaths.length - 1),
      };
    }
    const tailOffset = visibleTailSteps.indexOf(lbl.stepIndex);
    return {
      ...lbl,
      stepIndex: basePostPath + Math.max(0, tailOffset),
    };
  });

  const maxTailStep = visibleLabels.reduce((maxVal, l) => Math.max(maxVal, l.stepIndex + 1), 0);
  const currentTierHint =
    tierHintsMap[unlockedTier] ??
    (unlockedTier >= 2 ? tierHintsMap[2] : null) ??
    tierHintsMap[1];

  return {
    visiblePaths,
    visibleLabels,
    visibleStepCount: Math.max(visiblePaths.length, maxTailStep),
    unlockedTier,
    hiddenPathCount,
    hasMoreTiers: unlockedTier < 3 && (hiddenPathCount > 0 || nextAvailableTier !== null),
    nextAvailableTier: unlockedTier < 3 ? (nextAvailableTier ?? ((unlockedTier + 1) as SocraticTier)) : null,
    currentTierHint,
    tierHints: tierHintsMap,
  };
}

function parseCellCoord(cell: string): { col: number; row: number } | null {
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

function areCellsNearby(cellA: string, cellB: string, maxGridDistance = 1): boolean {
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

    if (prevRef && prevRef.pathId === refPt.pathId && nextRef && nextRef.pathId === refPt.pathId) {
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

function buildHotZoneSnapshot(
  digest: CompiledTelemetryDigest | null | undefined,
): Record<string, number> {
  const snapshot: Record<string, number> = {};
  if (!digest) {
    return snapshot;
  }
  for (const zone of digest.hotEraseUndoZones) {
    snapshot[zone.cell] = zone.totalCount;
  }
  return snapshot;
}

function findNewlyTriggeredHotZone(
  digest: CompiledTelemetryDigest | null | undefined,
  prevSnapshot: Readonly<Record<string, number>>,
  guidanceCells: Set<string>,
): { cell: string; count: number } | null {
  if (!digest || digest.hotEraseUndoZones.length === 0) {
    return null;
  }
  for (const zone of digest.hotEraseUndoZones) {
    const prev = prevSnapshot[zone.cell] ?? 0;
    if (zone.totalCount > prev) {
      if (guidanceCells.size === 0) {
        return { cell: zone.cell, count: zone.totalCount };
      }
      for (const gCell of guidanceCells) {
        if (areCellsNearby(zone.cell, gCell, 1)) {
          return { cell: zone.cell, count: zone.totalCount };
        }
      }
    }
  }
  return null;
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

/**
 * Evaluates telemetry friction changes immediately (e.g. repeated erases in guidance zone)
 * to auto-unlock the next Socratic tier without requiring another stroke first.
 */
export function evaluateAdaptiveFrictionChange(
  state: AdaptiveControllerState,
  telemetryDigest: CompiledTelemetryDigest | null | undefined,
  tracePaths: readonly TracePathStep[],
  options: AdaptiveEvaluationOptions = {},
): AdaptiveControllerState {
  if (state.guidanceMode !== 'socratic' || !telemetryDigest) {
    return state;
  }

  const nextSnapshot = buildHotZoneSnapshot(telemetryDigest);
  const candidatePaths = tracePaths.filter((step, idx) => {
    const tier = getEffectivePathTier(step, idx, tracePaths.length);
    return tier <= Math.min(3, state.unlockedTier + 1);
  });

  const createGeom = options.createGeometryElement ?? createHeadlessSvgGeometry;
  const guidanceCells = mapTracePathsToGridCells(
    candidatePaths,
    options.canvasWidth ?? 1280,
    options.canvasHeight ?? 720,
    options.scaleX ?? 1,
    options.scaleY ?? 1,
    createGeom,
  );

  const hotZone = findNewlyTriggeredHotZone(
    telemetryDigest,
    state.hotZoneCountSnapshot,
    guidanceCells,
  );

  if (!hotZone) {
    return {
      ...state,
      hotZoneCountSnapshot: nextSnapshot,
    };
  }

  const now = options.now ?? Date.now();
  if (state.unlockedTier < 3) {
    const nextTier = (state.unlockedTier + 1) as SocraticTier;
    return {
      ...state,
      unlockedTier: nextTier,
      consecutiveDeviations: 0,
      hotZoneCountSnapshot: nextSnapshot,
      escalationHistory: [
        ...state.escalationHistory,
        {
          from: state.unlockedTier,
          to: nextTier,
          reason: 'friction-hotzone',
          timestamp: now,
        },
      ],
      activeFeedback: {
        id: `adaptive-fb-${now}`,
        tone: 'escalate',
        title: `检测到涂改热区 ${hotZone.cell}，已渐进开启 Tier ${nextTier}`,
        message:
          nextTier === 2
            ? '已补充方向骨架提示线，顺着辅助方向再试试看'
            : '已展开完整参考路径，可对照微调或开启慢放微练',
        triggerReason: 'friction-hotzone',
        timestamp: now,
      },
    };
  }

  return {
    ...state,
    hotZoneCountSnapshot: nextSnapshot,
    activeFeedback: {
      id: `adaptive-fb-${now}`,
      tone: 'info',
      title: `热区 ${hotZone.cell} 反复修改中`,
      message: '全部分层引导已解锁，若有偏离段可开启「偏离段慢放微练」专项纠正',
      triggerReason: 'friction-hotzone',
      timestamp: now,
    },
  };
}

/**
 * Evaluates a user's newly completed stroke against unlocked & next-tier reference paths.
 * Enforces **smooth restraint** when aligned and **progressive awakening** when blocked.
 */
export function evaluateAdaptiveStrokeStep(
  state: AdaptiveControllerState,
  latestStroke: Stroke | null,
  tracePaths: readonly TracePathStep[],
  telemetryDigest?: CompiledTelemetryDigest | null,
  options: AdaptiveEvaluationOptions = {},
): AdaptiveStepEvaluationResult {
  const now = options.now ?? Date.now();

  if (state.guidanceMode !== 'socratic' || !latestStroke || tracePaths.length === 0) {
    return {
      nextState: state,
      aligned: false,
      didEscalate: false,
      localPrecisionScore: null,
      directionCosine: null,
    };
  }

  const createGeom = options.createGeometryElement ?? createHeadlessSvgGeometry;
  const candidatePaths = tracePaths.filter((step, idx) => {
    const tier = getEffectivePathTier(step, idx, tracePaths.length);
    return tier <= Math.min(3, state.unlockedTier + 1);
  });

  const referencePoints = sampleSvgReferencePaths(
    candidatePaths,
    options.sampleStepPx,
    createGeom,
  );
  const resampledGroups = resampleUserStrokes(
    [latestStroke],
    options.sampleStepPx,
    options.scaleX,
    options.scaleY,
  );

  const nextSnapshot = buildHotZoneSnapshot(telemetryDigest);

  if (referencePoints.length === 0 || resampledGroups.length === 0) {
    return {
      nextState: {
        ...state,
        lastEvaluatedStrokeId: latestStroke.id,
        hotZoneCountSnapshot: nextSnapshot,
      },
      aligned: false,
      didEscalate: false,
      localPrecisionScore: null,
      directionCosine: null,
    };
  }

  const localScoreResult = evaluateSampledPointSets(resampledGroups, referencePoints, options);
  const directionCosine = computeStrokeDirectionAlignment(resampledGroups[0]!, referencePoints);

  const alignThreshold = options.alignScoreThreshold ?? DEFAULT_ALIGN_SCORE_THRESHOLD;
  const minDirCosine = options.minDirectionCosine ?? DEFAULT_MIN_DIRECTION_COSINE;
  const consecutiveLimit =
    options.consecutiveEscalateThreshold ?? DEFAULT_CONSECUTIVE_ESCALATE_THRESHOLD;

  const isAligned =
    localScoreResult.precisionScore >= alignThreshold &&
    localScoreResult.deviatedSegments.length === 0 &&
    (directionCosine === null || directionCosine >= minDirCosine);

  if (isAligned) {
    return {
      nextState: {
        ...state,
        consecutiveDeviations: 0,
        lastEvaluatedStrokeId: latestStroke.id,
        lastLocalFitScore: localScoreResult.precisionScore,
        hotZoneCountSnapshot: nextSnapshot,
        activeFeedback: {
          id: `adaptive-fb-${now}`,
          tone: 'restraint',
          title: '思路契合，继续自主推导',
          message:
            state.unlockedTier < 3
              ? '当前落笔位置与走势吻合，保持自主探索（已克制剧透后续步骤）'
              : '落笔走势精准契合参考轨迹，继续完成作答',
          triggerReason: 'stroke-aligned',
          timestamp: now,
        },
      },
      aligned: true,
      didEscalate: false,
      localPrecisionScore: localScoreResult.precisionScore,
      directionCosine,
    };
  }

  const guidanceCells = mapTracePathsToGridCells(
    candidatePaths,
    options.canvasWidth ?? 1280,
    options.canvasHeight ?? 720,
    options.scaleX ?? 1,
    options.scaleY ?? 1,
    createGeom,
  );
  const triggeredHotZone = findNewlyTriggeredHotZone(
    telemetryDigest,
    state.hotZoneCountSnapshot,
    guidanceCells,
  );

  if (triggeredHotZone && state.unlockedTier < 3) {
    const nextTier = (state.unlockedTier + 1) as SocraticTier;
    return {
      nextState: {
        ...state,
        unlockedTier: nextTier,
        consecutiveDeviations: 0,
        lastEvaluatedStrokeId: latestStroke.id,
        lastLocalFitScore: localScoreResult.precisionScore,
        hotZoneCountSnapshot: nextSnapshot,
        escalationHistory: [
          ...state.escalationHistory,
          {
            from: state.unlockedTier,
            to: nextTier,
            reason: 'friction-hotzone',
            timestamp: now,
          },
        ],
        activeFeedback: {
          id: `adaptive-fb-${now}`,
          tone: 'escalate',
          title: `检测到热区 ${triggeredHotZone.cell} 遇阻，已开启 Tier ${nextTier}`,
          message:
            nextTier === 2
              ? '已补充方向趋势引导线，顺着线索继续尝试'
              : '已展开完整参考路径，助你定位误差来源',
          triggerReason: 'friction-hotzone',
          timestamp: now,
        },
      },
      aligned: false,
      didEscalate: true,
      localPrecisionScore: localScoreResult.precisionScore,
      directionCosine,
    };
  }

  const nextConsecutive = state.consecutiveDeviations + 1;
  if (nextConsecutive >= consecutiveLimit && state.unlockedTier < 3) {
    const nextTier = (state.unlockedTier + 1) as SocraticTier;
    return {
      nextState: {
        ...state,
        unlockedTier: nextTier,
        consecutiveDeviations: 0,
        lastEvaluatedStrokeId: latestStroke.id,
        lastLocalFitScore: localScoreResult.precisionScore,
        hotZoneCountSnapshot: nextSnapshot,
        escalationHistory: [
          ...state.escalationHistory,
          {
            from: state.unlockedTier,
            to: nextTier,
            reason: 'repeated-deviation',
            timestamp: now,
          },
        ],
        activeFeedback: {
          id: `adaptive-fb-${now}`,
          tone: 'escalate',
          title: `连续 ${nextConsecutive} 笔偏离目标区，已开启 Tier ${nextTier} 提示`,
          message:
            nextTier === 2
              ? '方向趋势与骨架辅助线已淡入，观察角度与比例'
              : '完整精解路径已展开，可点击「偏离段慢放微练」逐段纠正',
          triggerReason: 'repeated-deviation',
          timestamp: now,
        },
      },
      aligned: false,
      didEscalate: true,
      localPrecisionScore: localScoreResult.precisionScore,
      directionCosine,
    };
  }

  return {
    nextState: {
      ...state,
      consecutiveDeviations: nextConsecutive,
      lastEvaluatedStrokeId: latestStroke.id,
      lastLocalFitScore: localScoreResult.precisionScore,
      hotZoneCountSnapshot: nextSnapshot,
      activeFeedback: {
        id: `adaptive-fb-${now}`,
        tone: 'info',
        title: '这一笔与参考方向略有出入',
        message:
          state.unlockedTier < 3
            ? '先回看当前破题锚点再试一笔；需要时可点击「下一层提示」'
            : '若局部反复跑偏，可开启「偏离段慢放微练」专项纠偏',
        triggerReason: 'mild-deviation',
        timestamp: now,
      },
    },
    aligned: false,
    didEscalate: false,
    localPrecisionScore: localScoreResult.precisionScore,
    directionCosine,
  };
}

/**
 * Manually steps forward one Socratic scaffolding tier (`1 -> 2 -> 3`).
 */
export function escalateAdaptiveTier(
  state: AdaptiveControllerState,
  now = Date.now(),
): AdaptiveControllerState {
  if (state.unlockedTier >= 3) {
    return {
      ...state,
      activeFeedback: {
        id: `adaptive-fb-${now}`,
        tone: 'complete',
        title: '已展开全部 3 层精解引导',
        message: '可切换临摹动画或对照偏离段开启 0.5x 慢放微练',
        triggerReason: 'manual-escalate',
        timestamp: now,
      },
    };
  }

  const nextTier = (state.unlockedTier + 1) as SocraticTier;
  return {
    ...state,
    guidanceMode: 'socratic',
    unlockedTier: nextTier,
    consecutiveDeviations: 0,
    escalationHistory: [
      ...state.escalationHistory,
      {
        from: state.unlockedTier,
        to: nextTier,
        reason: 'manual',
        timestamp: now,
      },
    ],
    activeFeedback: {
      id: `adaptive-fb-${now}`,
      tone: 'escalate',
      title: `已解锁 Tier ${nextTier} ${nextTier === 2 ? '方向骨架' : '完整精解'}`,
      message:
        nextTier === 2
          ? '第二层辅助趋势线已淡入画布，可据此推进辅助构造'
          : '全部推导路径已完整展示，可直接核对或一键写入笔记',
      triggerReason: 'manual-escalate',
      timestamp: now,
    },
  };
}

/**
 * Switches between Standard Mode (`standard`) and Socratic Progressive Mode (`socratic`).
 */
export function setAdaptiveGuidanceMode(
  state: AdaptiveControllerState,
  mode: GuidanceMode,
  now = Date.now(),
): AdaptiveControllerState {
  if (state.guidanceMode === mode) {
    return state;
  }
  if (mode === 'standard') {
    return {
      ...state,
      guidanceMode: 'standard',
      unlockedTier: 3,
      consecutiveDeviations: 0,
      activeFeedback: {
        id: `adaptive-fb-${now}`,
        tone: 'info',
        title: '已切换为标准直接模式',
        message: '将直接展示全部步骤与标注，保持标准逐笔体验',
        triggerReason: 'manual-step-change',
        timestamp: now,
      },
    };
  }
  return {
    ...state,
    guidanceMode: 'socratic',
    unlockedTier: 1,
    consecutiveDeviations: 0,
    activeFeedback: {
      id: `adaptive-fb-${now}`,
      tone: 'info',
      title: '已开启苏格拉底引导（Tier 1/3）',
      message: '默认仅呈现破题锚点与启发问句，随你的书写表现动态唤醒后续线索',
      triggerReason: 'manual-step-change',
      timestamp: now,
    },
  };
}

/**
 * Toggles Micro-Drill 0.5x loop animation focused strictly on the nearest corrective
 * reference slice corresponding to detected `deviatedSegments`.
 */
export function toggleAdaptiveMicroDrill(
  state: AdaptiveControllerState,
  deviatedSegments: readonly DeviatedSegment[],
  referencePoints: readonly ReferenceSamplePoint[],
  segmentId?: string,
  now = Date.now(),
): AdaptiveControllerState {
  if (state.microDrillActive && (!segmentId || segmentId === state.microDrillSegmentId)) {
    return {
      ...state,
      microDrillActive: false,
      microDrillSegmentId: null,
      microDrillPathD: null,
      activeFeedback: null,
    };
  }

  const target =
    (segmentId ? deviatedSegments.find((seg) => seg.id === segmentId) : undefined) ??
    deviatedSegments[0];

  if (!target) {
    return {
      ...state,
      microDrillActive: false,
      microDrillSegmentId: null,
      microDrillPathD: null,
    };
  }

  const correctivePathD = extractReferenceSliceForDeviation(target, referencePoints);

  return {
    ...state,
    microDrillActive: true,
    microDrillSegmentId: target.id,
    microDrillPathD: correctivePathD,
    activeFeedback: {
      id: `adaptive-fb-${now}`,
      tone: 'micro_drill',
      title: '偏离段 0.5x 慢放微练已开启',
      message: `正在局部循环演示最大偏移 ${Math.round(target.maxDeviationPx)}px 处对应的正确运笔段`,
      triggerReason: 'micro-drill',
      timestamp: now,
    },
  };
}
