import type { TraceAnchorItem, TracePathStep } from '../ai/types.ts';
import type { Point, Stroke } from '../canvas/types.ts';

export interface ReferenceSamplePoint {
  readonly x: number;
  readonly y: number;
  readonly pathIndex: number;
  readonly pathId: string;
}

export interface ResampledUserPoint {
  readonly x: number;
  readonly y: number;
  readonly strokeId: string;
}

export interface DeviatedSegment {
  readonly id: string;
  readonly strokeId: string;
  readonly points: readonly Point[];
  readonly pathD: string;
  readonly maxDeviationPx: number;
  readonly avgDeviationPx: number;
}

export interface TraceScoreResult {
  readonly hasUserStrokes: boolean;
  readonly score: number;
  readonly precisionScore: number;
  readonly coverageRatio: number;
  readonly forwardMeanDistancePx: number;
  readonly backwardMeanDistancePx: number;
  readonly chamferDistancePx: number;
  readonly referencePointCount: number;
  readonly userPointCount: number;
  readonly deviatedSegments: readonly DeviatedSegment[];
}

export interface SvgGeometryLike {
  getTotalLength(): number;
  getPointAtLength(distance: number): { readonly x: number; readonly y: number };
}

export interface TraceEvaluationOptions {
  /** Uniform sampling spacing in SVG coordinates (default: 6). */
  readonly sampleStepPx?: number;
  /** Deviation threshold in SVG coordinates beyond which segments are flagged (default: 18). */
  readonly deviationThresholdPx?: number;
  /** Exponential decay scale in px for normalizing Chamfer distance to 0-100 (default: 34). */
  readonly scoreDecayPx?: number;
  /** Sub-threshold human hand jitter allowance in px that still yields 100 (default: 2.5). */
  readonly graceRadiusPx?: number;
  /** Tolerance radius in px for coverage ratio calculation (default: 18). */
  readonly coverageRadiusPx?: number;
  /** Scale multiplier from canvas CSS coords to SVG viewBox coords (default: 1). */
  readonly scaleX?: number;
  readonly scaleY?: number;
  /** Optional factory for creating SVGGeometryElement instances (useful in headless tests). */
  readonly createGeometryElement?: (d: string) => SvgGeometryLike | null;
}

const DEFAULT_SAMPLE_STEP_PX = 6;
const DEFAULT_DEVIATION_THRESHOLD_PX = 18;
const DEFAULT_SCORE_DECAY_PX = 34;
const DEFAULT_GRACE_RADIUS_PX = 2.5;
const DEFAULT_COVERAGE_RADIUS_PX = 18;
const MAX_SAMPLES_PER_PATH = 450;

function defaultCreateSvgGeometry(d: string): SvgGeometryLike | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  el.setAttribute('d', d);
  return el;
}

/**
 * Uniformly discretizes AI-generated SVG paths into reference points using
 * `SVGGeometryElement.getPointAtLength()`.
 */
export function sampleSvgReferencePaths(
  tracePaths: readonly TracePathStep[],
  sampleStepPx = DEFAULT_SAMPLE_STEP_PX,
  createGeometryElement: (d: string) => SvgGeometryLike | null = defaultCreateSvgGeometry,
): ReferenceSamplePoint[] {
  const safeStep = Math.max(1, sampleStepPx);
  const samples: ReferenceSamplePoint[] = [];

  tracePaths.forEach((step, pathIndex) => {
    const geom = createGeometryElement(step.d);
    if (!geom) {
      return;
    }

    let totalLength = 0;
    try {
      totalLength = geom.getTotalLength();
    } catch {
      return;
    }

    if (!Number.isFinite(totalLength) || totalLength <= 0) {
      return;
    }

    const rawCount = Math.ceil(totalLength / safeStep);
    const segmentCount = Math.max(1, Math.min(MAX_SAMPLES_PER_PATH, rawCount));

    for (let i = 0; i <= segmentCount; i += 1) {
      const dist = (i / segmentCount) * totalLength;
      try {
        const pt = geom.getPointAtLength(dist);
        if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          samples.push({
            x: pt.x,
            y: pt.y,
            pathIndex,
            pathId: step.id,
          });
        }
      } catch {
        // Skip invalid sample length
      }
    }
  });

  return samples;
}

/**
 * Resamples a raw polyline to uniform arc-length intervals so fast and slow user
 * strokes carry consistent spatial weight in Chamfer distance evaluation.
 */
export function resamplePolyline(
  points: readonly Point[],
  sampleStepPx = DEFAULT_SAMPLE_STEP_PX,
): Point[] {
  if (points.length === 0) {
    return [];
  }
  const first = points[0];
  if (!first) {
    return [];
  }
  if (points.length === 1) {
    return [{ x: first.x, y: first.y }];
  }

  const step = Math.max(1, sampleStepPx);
  const resampled: Point[] = [{ x: first.x, y: first.y }];
  let accumulated = 0;
  let prev = first;

  for (let i = 1; i < points.length; i += 1) {
    const curr = points[i];
    if (!curr) continue;

    let segStartX = prev.x;
    let segStartY = prev.y;
    const dx = curr.x - segStartX;
    const dy = curr.y - segStartY;
    let segRemaining = Math.hypot(dx, dy);

    if (segRemaining === 0) {
      continue;
    }

    const ux = dx / segRemaining;
    const uy = dy / segRemaining;

    while (accumulated + segRemaining >= step) {
      const needed = step - accumulated;
      segStartX += ux * needed;
      segStartY += uy * needed;
      resampled.push({ x: segStartX, y: segStartY });
      segRemaining -= needed;
      accumulated = 0;
    }

    accumulated += segRemaining;
    prev = curr;
  }

  const last = points[points.length - 1];
  const lastResampled = resampled[resampled.length - 1];
  if (last && lastResampled) {
    const tailDist = Math.hypot(last.x - lastResampled.x, last.y - lastResampled.y);
    if (tailDist > step * 0.25) {
      resampled.push({ x: last.x, y: last.y });
    }
  }

  return resampled;
}

export function resampleUserStrokes(
  strokes: readonly Stroke[],
  sampleStepPx = DEFAULT_SAMPLE_STEP_PX,
  scaleX = 1,
  scaleY = 1,
): ResampledUserPoint[][] {
  return strokes
    .map((stroke) => {
      const scaledPoints: Point[] = stroke.points.map((pt) => ({
        x: pt.x * scaleX,
        y: pt.y * scaleY,
      }));
      const resampled = resamplePolyline(scaledPoints, sampleStepPx);
      return resampled.map((pt) => ({
        x: pt.x,
        y: pt.y,
        strokeId: stroke.id,
      }));
    })
    .filter((pts) => pts.length > 0);
}

function minDistanceToPointSet(target: Point, candidates: readonly Point[]): number {
  let minSq = Infinity;
  for (const cand of candidates) {
    const dx = target.x - cand.x;
    const dy = target.y - cand.y;
    const distSq = dx * dx + dy * dy;
    if (distSq < minSq) {
      minSq = distSq;
    }
  }
  return minSq === Infinity ? 0 : Math.sqrt(minSq);
}

export function buildSvgPathFromPoints(points: readonly Point[]): string {
  const first = points[0];
  if (!first) return '';
  if (points.length === 1) {
    return `M ${first.x.toFixed(1)} ${first.y.toFixed(1)} L ${(first.x + 0.5).toFixed(1)} ${(first.y + 0.5).toFixed(1)}`;
  }

  const commands: string[] = [`M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`];
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i];
    if (!pt) continue;
    commands.push(`L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`);
  }
  return commands.join(' ');
}

/**
 * Normalizes a pixel distance to a 0-100 tracing fit score using smooth exponential decay.
 */
export function normalizeDistanceToScore(
  distancePx: number,
  decayPx = DEFAULT_SCORE_DECAY_PX,
  graceRadiusPx = DEFAULT_GRACE_RADIUS_PX,
): number {
  if (!Number.isFinite(distancePx)) {
    return 0;
  }
  const effectiveDist = Math.max(0, distancePx - graceRadiusPx);
  const raw = 100 * Math.exp(-effectiveDist / Math.max(1, decayPx));
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/**
 * Evaluates pre-sampled user stroke groups against pre-sampled reference points.
 * Pure mathematical core (zero DOM dependency).
 */
export function evaluateSampledPointSets(
  userStrokeGroups: readonly (readonly ResampledUserPoint[])[],
  referencePoints: readonly ReferenceSamplePoint[],
  options?: Pick<
    TraceEvaluationOptions,
    'deviationThresholdPx' | 'scoreDecayPx' | 'graceRadiusPx' | 'coverageRadiusPx'
  >,
): TraceScoreResult {
  const deviationThresholdPx = options?.deviationThresholdPx ?? DEFAULT_DEVIATION_THRESHOLD_PX;
  const scoreDecayPx = options?.scoreDecayPx ?? DEFAULT_SCORE_DECAY_PX;
  const graceRadiusPx = options?.graceRadiusPx ?? DEFAULT_GRACE_RADIUS_PX;
  const coverageRadiusPx = options?.coverageRadiusPx ?? DEFAULT_COVERAGE_RADIUS_PX;

  const flatUserPoints = userStrokeGroups.flat();
  if (flatUserPoints.length === 0 || referencePoints.length === 0) {
    return {
      hasUserStrokes: false,
      score: 0,
      precisionScore: 0,
      coverageRatio: 0,
      forwardMeanDistancePx: 0,
      backwardMeanDistancePx: 0,
      chamferDistancePx: 0,
      referencePointCount: referencePoints.length,
      userPointCount: flatUserPoints.length,
      deviatedSegments: [],
    };
  }

  // Forward distances: user -> reference (precision & deviation extraction)
  let forwardSum = 0;
  const deviatedSegments: DeviatedSegment[] = [];
  let devCounter = 0;

  for (const strokeGroup of userStrokeGroups) {
    let runPoints: Point[] = [];
    let runMaxDev = 0;
    let runSumDev = 0;
    let strokeId = '';

    const flushRun = () => {
      if (runPoints.length >= 2) {
        devCounter += 1;
        deviatedSegments.push({
          id: `dev-seg-${devCounter}`,
          strokeId,
          points: runPoints,
          pathD: buildSvgPathFromPoints(runPoints),
          maxDeviationPx: runMaxDev,
          avgDeviationPx: runSumDev / runPoints.length,
        });
      }
      runPoints = [];
      runMaxDev = 0;
      runSumDev = 0;
    };

    for (const uPt of strokeGroup) {
      strokeId = uPt.strokeId;
      const dist = minDistanceToPointSet(uPt, referencePoints);
      forwardSum += dist;

      if (dist > deviationThresholdPx) {
        runPoints.push({ x: uPt.x, y: uPt.y });
        runSumDev += dist;
        if (dist > runMaxDev) {
          runMaxDev = dist;
        }
      } else {
        flushRun();
      }
    }

    flushRun();
  }

  // Backward distances: reference -> user (completeness / coverage)
  let backwardSum = 0;
  let coveredCount = 0;
  for (const rPt of referencePoints) {
    const dist = minDistanceToPointSet(rPt, flatUserPoints);
    backwardSum += dist;
    if (dist <= coverageRadiusPx) {
      coveredCount += 1;
    }
  }

  const forwardMean = forwardSum / flatUserPoints.length;
  const backwardMean = backwardSum / referencePoints.length;
  const chamferDistancePx = (forwardMean + backwardMean) / 2;

  const score = normalizeDistanceToScore(chamferDistancePx, scoreDecayPx, graceRadiusPx);
  const precisionScore = normalizeDistanceToScore(forwardMean, scoreDecayPx, graceRadiusPx);
  const coverageRatio = coveredCount / referencePoints.length;

  return {
    hasUserStrokes: true,
    score,
    precisionScore,
    coverageRatio,
    forwardMeanDistancePx: forwardMean,
    backwardMeanDistancePx: backwardMean,
    chamferDistancePx,
    referencePointCount: referencePoints.length,
    userPointCount: flatUserPoints.length,
    deviatedSegments,
  };
}

/**
 * Full end-to-end evaluator: discretizes AI SVG paths via `SVGGeometryElement.getPointAtLength()`,
 * resamples newly drawn user strokes, and computes bidirectional Chamfer fit score + deviations.
 */
export function evaluateTracing(
  userStrokes: readonly Stroke[],
  tracePaths: readonly TracePathStep[],
  options?: TraceEvaluationOptions,
): TraceScoreResult {
  const sampleStepPx = options?.sampleStepPx ?? DEFAULT_SAMPLE_STEP_PX;
  const scaleX = options?.scaleX ?? 1;
  const scaleY = options?.scaleY ?? 1;

  const referencePoints = sampleSvgReferencePaths(
    tracePaths,
    sampleStepPx,
    options?.createGeometryElement,
  );
  const userGroups = resampleUserStrokes(userStrokes, sampleStepPx, scaleX, scaleY);

  return evaluateSampledPointSets(userGroups, referencePoints, options);
}

export interface AnchorZonePracticeEvaluation {
  readonly hasUserStrokes: boolean;
  readonly score: number;
  readonly proximityScore: number;
  readonly coverageRatio: number;
  readonly coveredAnchors: number;
  readonly totalAnchors: number;
  readonly meanDistancePx: number;
}

/**
 * Computes anchor-zone fit & completion metrics when guidance operates in pure-anchor mode (`tracePaths` empty).
 */
export function evaluateAnchorZonePractice(
  userStrokes: readonly Stroke[],
  anchors: readonly TraceAnchorItem[],
  options?: Pick<
    TraceEvaluationOptions,
    'sampleStepPx' | 'deviationThresholdPx' | 'scoreDecayPx' | 'graceRadiusPx' | 'scaleX' | 'scaleY'
  >,
): AnchorZonePracticeEvaluation {
  const totalAnchors = anchors.length;
  const sampleStepPx = options?.sampleStepPx ?? DEFAULT_SAMPLE_STEP_PX;
  const scaleX = options?.scaleX ?? 1;
  const scaleY = options?.scaleY ?? 1;
  const decayPx = options?.scoreDecayPx ?? DEFAULT_SCORE_DECAY_PX;
  const gracePx = options?.graceRadiusPx ?? DEFAULT_GRACE_RADIUS_PX;
  const deviationPx = options?.deviationThresholdPx ?? DEFAULT_DEVIATION_THRESHOLD_PX;

  const userPoints = resampleUserStrokes(userStrokes, sampleStepPx, scaleX, scaleY).flat();
  if (userPoints.length === 0 || totalAnchors === 0) {
    return {
      hasUserStrokes: userPoints.length > 0,
      score: 0,
      proximityScore: 0,
      coverageRatio: 0,
      coveredAnchors: 0,
      totalAnchors,
      meanDistancePx: 0,
    };
  }

  let forwardOffsetSum = 0;
  for (const pt of userPoints) {
    let bestEffective = Infinity;
    for (const anc of anchors) {
      const r = Math.max(20, anc.radius ?? 36);
      const rawDist = Math.hypot(pt.x - anc.x, pt.y - anc.y);
      const effective = Math.max(0, rawDist - r * 0.45);
      if (effective < bestEffective) {
        bestEffective = effective;
      }
    }
    forwardOffsetSum += Number.isFinite(bestEffective) ? bestEffective : 0;
  }

  let coveredAnchors = 0;
  for (const anc of anchors) {
    const r = Math.max(24, anc.radius ?? 36);
    const hitTol = Math.max(r * 1.45, deviationPx);
    let minAnchorDist = Infinity;
    for (const pt of userPoints) {
      const d = Math.hypot(pt.x - anc.x, pt.y - anc.y);
      if (d < minAnchorDist) {
        minAnchorDist = d;
      }
    }
    if (minAnchorDist <= hitTol) {
      coveredAnchors += 1;
    }
  }

  const meanDistancePx = forwardOffsetSum / userPoints.length;
  const proximityScore = normalizeDistanceToScore(meanDistancePx, decayPx, gracePx);
  const coverageRatio = coveredAnchors / totalAnchors;
  const score = Math.max(
    0,
    Math.min(100, Math.round(proximityScore * 0.65 + coverageRatio * 100 * 0.35)),
  );

  return {
    hasUserStrokes: true,
    score,
    proximityScore,
    coverageRatio,
    coveredAnchors,
    totalAnchors,
    meanDistancePx,
  };
}
