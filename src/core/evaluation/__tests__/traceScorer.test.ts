import { describe, expect, it } from 'vitest';
import type { TraceAnchorItem, TracePathStep } from '../../ai/types.ts';
import { computeStrokeBoundingBox } from '../../canvas/eraser.ts';
import type { Point, Stroke, StrokePoint } from '../../canvas/types.ts';
import {
  evaluateAnchorZonePractice,
  evaluateTracing,
  normalizeDistanceToScore,
  resamplePolyline,
  sampleSvgReferencePaths,
  type SvgGeometryLike,
} from '../traceScorer.ts';

/**
 * Lightweight mock implementing SVGGeometryElement.getTotalLength & getPointAtLength
 * for `M x y L x y ...` polyline paths in pure Node Vitest environments.
 */
function createMockSvgPolylineGeometry(d: string): SvgGeometryLike | null {
  const matches = [...d.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)];
  if (matches.length === 0) {
    return null;
  }

  const vertices: Point[] = matches.map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
  }));

  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < vertices.length; i += 1) {
    const a = vertices[i - 1]!;
    const b = vertices[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segLengths.push(len);
    total += len;
  }

  return {
    getTotalLength: () => total,
    getPointAtLength: (distance: number) => {
      if (vertices.length === 1 || total === 0) {
        return vertices[0]!;
      }
      const clamped = Math.max(0, Math.min(total, distance));
      let acc = 0;
      for (let i = 0; i < segLengths.length; i += 1) {
        const segLen = segLengths[i]!;
        const a = vertices[i]!;
        const b = vertices[i + 1]!;
        if (clamped <= acc + segLen || i === segLengths.length - 1) {
          const t = segLen === 0 ? 0 : (clamped - acc) / segLen;
          return {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
          };
        }
        acc += segLen;
      }
      return vertices[vertices.length - 1]!;
    },
  };
}

function makeUserStroke(id: string, coords: readonly Point[]): Stroke {
  const points: StrokePoint[] = coords.map((pt, i) => ({
    x: pt.x,
    y: pt.y,
    pressure: 0.5,
    t: i * 16,
  }));
  return {
    id,
    pageId: 'page-1',
    points,
    style: { tool: 'pen', color: '#18181b', size: 4, opacity: 1 },
    bbox: computeStrokeBoundingBox(points, 4),
    createdAt: Date.now(),
  };
}

describe('traceScorer sampling & resampling', () => {
  it('uniformly discretizes SVG paths via SVGGeometryElement.getPointAtLength', () => {
    const tracePaths: TracePathStep[] = [
      { id: 'p1', d: 'M 0 0 L 100 0', stepLabel: '水平线' },
      { id: 'p2', d: 'M 100 0 L 100 60', stepLabel: '垂直线' },
    ];

    const samples = sampleSvgReferencePaths(tracePaths, 10, createMockSvgPolylineGeometry);
    // p1 length 100 -> 11 points (0..100 step 10), p2 length 60 -> 7 points (0..60 step 10)
    expect(samples).toHaveLength(18);
    expect(samples[0]).toMatchObject({ x: 0, y: 0, pathIndex: 0, pathId: 'p1' });
    expect(samples[10]).toMatchObject({ x: 100, y: 0, pathIndex: 0 });
    expect(samples[samples.length - 1]).toMatchObject({ x: 100, y: 60, pathIndex: 1, pathId: 'p2' });
  });

  it('resamples user polylines to uniform arc-length intervals', () => {
    const sparseLine: Point[] = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
    ];
    const resampled = resamplePolyline(sparseLine, 10);
    expect(resampled).toHaveLength(6);
    expect(resampled.map((p) => Math.round(p.x))).toEqual([0, 10, 20, 30, 40, 50]);
  });
});

describe('traceScorer Chamfer evaluation & deviation detection', () => {
  const refPaths: TracePathStep[] = [
    { id: 'ref-1', d: 'M 100 100 L 300 100', stepLabel: '基准线段' },
  ];

  it('returns hasUserStrokes=false when no practice strokes exist', () => {
    const res = evaluateTracing([], refPaths, {
      createGeometryElement: createMockSvgPolylineGeometry,
    });
    expect(res.hasUserStrokes).toBe(false);
    expect(res.score).toBe(0);
    expect(res.deviatedSegments).toEqual([]);
  });

  it('scores 100 with zero deviations when user trace matches reference geometry', () => {
    const exactStroke = makeUserStroke('u1', [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
    ]);

    const res = evaluateTracing([exactStroke], refPaths, {
      sampleStepPx: 5,
      createGeometryElement: createMockSvgPolylineGeometry,
    });

    expect(res.hasUserStrokes).toBe(true);
    expect(res.chamferDistancePx).toBeCloseTo(0, 5);
    expect(res.score).toBe(100);
    expect(res.precisionScore).toBe(100);
    expect(res.coverageRatio).toBe(1);
    expect(res.deviatedSegments).toEqual([]);
  });

  it('rewards tight tracing (5px offset) and penalizes large drift (45px offset) with deviation flag', () => {
    const tightStroke = makeUserStroke('tight', [
      { x: 100, y: 105 },
      { x: 300, y: 105 },
    ]);
    const tightRes = evaluateTracing([tightStroke], refPaths, {
      sampleStepPx: 5,
      deviationThresholdPx: 18,
      createGeometryElement: createMockSvgPolylineGeometry,
    });

    expect(tightRes.score).toBeGreaterThanOrEqual(88);
    expect(tightRes.deviatedSegments).toHaveLength(0);

    const farStroke = makeUserStroke('far', [
      { x: 100, y: 145 },
      { x: 300, y: 145 },
    ]);
    const farRes = evaluateTracing([farStroke], refPaths, {
      sampleStepPx: 5,
      deviationThresholdPx: 18,
      createGeometryElement: createMockSvgPolylineGeometry,
    });

    expect(farRes.score).toBeLessThan(40);
    expect(farRes.deviatedSegments).toHaveLength(1);
    expect(farRes.deviatedSegments[0]?.maxDeviationPx).toBeCloseTo(45, 1);
    expect(farRes.deviatedSegments[0]?.pathD.startsWith('M ')).toBe(true);
  });

  it('captures bidirectional coverage penalty when only half of reference is traced', () => {
    const multiPaths: TracePathStep[] = [
      { id: 'r1', d: 'M 0 0 L 200 0', stepLabel: '左段' },
      { id: 'r2', d: 'M 0 120 L 200 120', stepLabel: '右段' },
    ];
    const halfStroke = makeUserStroke('half', [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ]);

    const res = evaluateTracing([halfStroke], multiPaths, {
      sampleStepPx: 10,
      createGeometryElement: createMockSvgPolylineGeometry,
    });

    // Forward precision is exact, but backward distance includes uncovered second line
    expect(res.precisionScore).toBe(100);
    expect(res.coverageRatio).toBeCloseTo(0.5, 1);
    expect(res.backwardMeanDistancePx).toBeGreaterThan(50);
    expect(res.score).toBeLessThan(60);
  });

  it('isolates only the locally deviated middle bulge rather than flagging accurate ends', () => {
    const detourStroke = makeUserStroke('detour', [
      { x: 100, y: 100 },
      { x: 160, y: 100 },
      { x: 200, y: 145 }, // localized 45px detour in the middle
      { x: 240, y: 100 },
      { x: 300, y: 100 },
    ]);

    const res = evaluateTracing([detourStroke], refPaths, {
      sampleStepPx: 5,
      deviationThresholdPx: 18,
      createGeometryElement: createMockSvgPolylineGeometry,
    });

    expect(res.deviatedSegments).toHaveLength(1);
    const seg = res.deviatedSegments[0]!;
    expect(seg.maxDeviationPx).toBeGreaterThan(40);
    // All points inside the isolated segment should stay strictly within the middle detour zone
    for (const pt of seg.points) {
      expect(pt.x).toBeGreaterThan(150);
      expect(pt.x).toBeLessThan(250);
    }
  });

  it('supports viewport coordinate scaling when canvas was resized', () => {
    // Reference is in 1000x800, user drew on 500x400 viewport -> scaleX=2, scaleY=2
    const scaledStroke = makeUserStroke('scaled', [
      { x: 50, y: 50 },
      { x: 150, y: 50 },
    ]);

    const res = evaluateTracing([scaledStroke], refPaths, {
      sampleStepPx: 5,
      scaleX: 2,
      scaleY: 2,
      createGeometryElement: createMockSvgPolylineGeometry,
    });

    expect(res.score).toBe(100);
    expect(res.chamferDistancePx).toBeCloseTo(0, 5);
  });

  it('normalizes distances monotonically in [0, 100]', () => {
    expect(normalizeDistanceToScore(0)).toBe(100);
    expect(normalizeDistanceToScore(2)).toBe(100);
    expect(normalizeDistanceToScore(10)).toBeGreaterThan(normalizeDistanceToScore(25));
    expect(normalizeDistanceToScore(500)).toBe(0);
    expect(normalizeDistanceToScore(Infinity)).toBe(0);
  });

  it('evaluates pure-anchor zone fit score and coverage cleanly when tracePaths is empty', () => {
    const anchors: readonly TraceAnchorItem[] = [
      {
        id: 'anc-1',
        number: 1,
        x: 200,
        y: 200,
        radius: 36,
        title: '顶点 A',
        detail: '过 A 作高',
        stepIndex: 0,
      },
      {
        id: 'anc-2',
        number: 2,
        x: 500,
        y: 400,
        radius: 36,
        title: '垂足 H',
        detail: '落于底边 BC',
        stepIndex: 1,
      },
    ];

    const emptyEval = evaluateAnchorZonePractice([], anchors);
    expect(emptyEval.hasUserStrokes).toBe(false);
    expect(emptyEval.totalAnchors).toBe(2);
    expect(emptyEval.coveredAnchors).toBe(0);

    // Draw a practice stroke landing right inside anchor #1 spotlight
    const hitOne = makeUserStroke('u-anc-1', [
      { x: 192, y: 196 },
      { x: 208, y: 204 },
    ]);
    const partialEval = evaluateAnchorZonePractice([hitOne], anchors);
    expect(partialEval.hasUserStrokes).toBe(true);
    expect(partialEval.coveredAnchors).toBe(1);
    expect(partialEval.coverageRatio).toBeCloseTo(0.5, 2);
    expect(partialEval.score).toBeGreaterThanOrEqual(75);

    // Add second stroke landing inside anchor #2 spotlight -> full 2/2 coverage & high fit
    const hitTwo = makeUserStroke('u-anc-2', [
      { x: 495, y: 396 },
      { x: 506, y: 405 },
    ]);
    const fullEval = evaluateAnchorZonePractice([hitOne, hitTwo], anchors);
    expect(fullEval.coveredAnchors).toBe(2);
    expect(fullEval.coverageRatio).toBe(1);
    expect(fullEval.score).toBeGreaterThanOrEqual(95);
  });
});
