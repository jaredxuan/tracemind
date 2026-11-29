import { describe, expect, it } from 'vitest';
import { computeStrokeBoundingBox } from '../../canvas/eraser.ts';
import type { Stroke, StrokePoint } from '../../canvas/types.ts';
import { computeGridMetrics } from '../../vision/gridSnapshot.ts';
import {
  CognitiveProcessTracker,
  TELEMETRY_ERASE_UNDO_WINDOW_MS,
  analyzeStrokeKinematics,
  compileTelemetryDigest,
  formatGridCellRange,
  getAllGridCellLabels,
  parseGridCellCoords,
  resolveStrokeGridCells,
} from '../processTracker.ts';

const CANVAS_W = 1000;
const CANVAS_H = 1000;

function cellCenter(colIndex: number, rowIndex: number): { x: number; y: number } {
  return {
    x: colIndex * 100 + 50,
    y: rowIndex * 100 + 50,
  };
}

function makeStrokeInCell(
  id: string,
  colIndex: number,
  rowIndex: number,
  createdAt: number,
  options?: { readonly points?: readonly StrokePoint[]; readonly text?: string },
): Stroke {
  const c = cellCenter(colIndex, rowIndex);
  const points: readonly StrokePoint[] = options?.points ?? [
    { x: c.x - 15, y: c.y, pressure: 0.5, t: 0 },
    { x: c.x, y: c.y, pressure: 0.52, t: 25 },
    { x: c.x + 15, y: c.y, pressure: 0.51, t: 50 },
  ];
  return {
    id,
    pageId: 'page-1',
    points,
    style: { tool: 'pen', color: '#18181b', size: 4, opacity: 1 },
    bbox: computeStrokeBoundingBox(points, 4),
    createdAt,
    ...(options?.text
      ? {
          textAnnotation: {
            text: options.text,
            x: c.x,
            y: c.y,
            fontSize: 18,
            color: '#10b981',
          },
        }
      : {}),
  };
}

describe('4D CognitiveProcessTracker & compileTelemetryDigest', () => {
  it('generates 100 grid labels A1-J10 matching gridSnapshot computeGridMetrics', () => {
    const labels = getAllGridCellLabels();
    const metrics = computeGridMetrics(CANVAS_W, CANVAS_H);
    expect(labels).toHaveLength(100);
    expect(labels).toEqual(metrics.cells.map((cell) => cell.label));
    expect(labels[0]).toBe('A1');
    expect(labels[99]).toBe('J10');
  });

  it('parses valid grid coordinates case-insensitively and rejects out-of-range inputs', () => {
    expect(parseGridCellCoords('C4')).toEqual({ col: 2, row: 3 });
    expect(parseGridCellCoords(' j10 ')).toEqual({ col: 9, row: 9 });
    expect(parseGridCellCoords('A0')).toBeNull();
    expect(parseGridCellCoords('A11')).toBeNull();
    expect(parseGridCellCoords('K5')).toBeNull();
    expect(parseGridCellCoords('bad')).toBeNull();
  });

  it('maps stroke points to unique A1-J10 cells without duplicating within a cell', () => {
    // Spans C4 (col=2,row=3) -> D4 (col=3,row=3) -> E6 (col=4,row=5)
    const stroke = makeStrokeInCell('s-span', 2, 3, 1000, {
      points: [
        { x: 220, y: 320, pressure: 0.5, t: 0 },
        { x: 260, y: 340, pressure: 0.5, t: 10 },
        { x: 350, y: 350, pressure: 0.5, t: 20 },
        { x: 450, y: 550, pressure: 0.5, t: 30 },
      ],
    });
    expect(resolveStrokeGridCells(stroke, CANVAS_W, CANVAS_H)).toEqual(['C4', 'D4', 'E6']);
  });

  it('includes textAnnotation coordinates when resolving stroke cells', () => {
    const annStroke = makeStrokeInCell('s-ann', 5, 2, 1000, { text: '果肉' });
    expect(resolveStrokeGridCells(annStroke, CANVAS_W, CANVAS_H)).toEqual(['F3']);
  });

  it('formats bounding cell ranges cleanly for single-cell and multi-cell focus spans', () => {
    expect(formatGridCellRange([])).toBe('');
    expect(formatGridCellRange(['C4', 'C4'])).toBe('C4');
    expect(formatGridCellRange(['E6', 'C4', 'D5'])).toBe('C4–E6');
  });

  it('returns empty promptDigest and zero heat scores for an idle empty tracker', () => {
    const tracker = new CognitiveProcessTracker();
    const digest = tracker.compileDigest();
    expect(digest.hasAnomaly).toBe(false);
    expect(digest.promptDigest).toBe('');
    expect(Object.values(digest.cellHeatScores).every((score) => score === 0)).toBe(true);
  });

  it('returns empty promptDigest when user draws smooth fluent strokes quickly without hesitation', () => {
    const tracker = new CognitiveProcessTracker();
    const fluentPoints = (offsetY: number): StrokePoint[] => [
      { x: 100, y: offsetY, pressure: 0.5, t: 0 },
      { x: 140, y: offsetY, pressure: 0.51, t: 80 },
      { x: 180, y: offsetY, pressure: 0.52, t: 160 },
      { x: 220, y: offsetY, pressure: 0.51, t: 240 },
      { x: 260, y: offsetY, pressure: 0.5, t: 320 },
    ];
    tracker.recordStroke(makeStrokeInCell('f1', 1, 1, 1000, { points: fluentPoints(120) }), CANVAS_W, CANVAS_H);
    tracker.recordStroke(makeStrokeInCell('f2', 1, 1, 2000, { points: fluentPoints(150) }), CANVAS_W, CANVAS_H);

    const digest = tracker.compileDigest({ now: 2100 });
    expect(digest.hasAnomaly).toBe(false);
    expect(digest.promptDigest).toBe('');
    expect(digest.recentFocusRange).toBe('B2–C2');
  });

  it('flags >= 2 erasures in the same cell within 30s as a high-friction hot zone', () => {
    const tracker = new CognitiveProcessTracker();
    const c4a = makeStrokeInCell('c4-1', 2, 3, 1000);
    const c4b = makeStrokeInCell('c4-2', 2, 3, 2000);
    const c4c = makeStrokeInCell('c4-3', 2, 3, 3000);

    tracker.recordErase([c4a], CANVAS_W, CANVAS_H, 5000);
    tracker.recordErase([c4b], CANVAS_W, CANVAS_H, 9000);
    tracker.recordErase([c4c], CANVAS_W, CANVAS_H, 12000);

    const digest = tracker.compileDigest({ now: 12500 });
    expect(digest.hasAnomaly).toBe(true);
    expect(digest.hotEraseUndoZones[0]).toEqual({
      cell: 'C4',
      eraseCount: 3,
      undoCount: 0,
      totalCount: 3,
    });
    expect(digest.cellHeatScores['C4']).toBeGreaterThanOrEqual(0.75);
    expect(digest.promptDigest).toContain('高频涂改热区 C4(擦除3次)');
  });

  it('keeps promptDigest empty on a single isolated erase while adding subtle visual heat', () => {
    const tracker = new CognitiveProcessTracker();
    tracker.recordErase([makeStrokeInCell('c4-single', 2, 3, 1000)], CANVAS_W, CANVAS_H, 5000);

    const digest = tracker.compileDigest({ now: 6000 });
    expect(digest.hasAnomaly).toBe(false);
    expect(digest.promptDigest).toBe('');
    expect(digest.cellHeatScores['C4']).toBeGreaterThan(0);
    expect(digest.cellHeatScores['C4']).toBeLessThan(0.4);
  });

  it('aggregates mixed erase and undo events in the same cell across the 30s window', () => {
    const tracker = new CognitiveProcessTracker();
    const s1 = makeStrokeInCell('m1', 2, 3, 1000);
    const s2 = makeStrokeInCell('m2', 2, 3, 2000);

    tracker.recordErase([s1], CANVAS_W, CANVAS_H, 10_000);
    tracker.recordUndo([s2], CANVAS_W, CANVAS_H, 18_000);

    const digest = tracker.compileDigest({ now: 20_000 });
    expect(digest.hotEraseUndoZones[0]).toEqual({
      cell: 'C4',
      eraseCount: 1,
      undoCount: 1,
      totalCount: 2,
    });
    expect(digest.promptDigest).toContain('C4(擦除1次/撤回1次)');
  });

  it('expires erase/undo friction events outside the 30-second sliding window', () => {
    const tracker = new CognitiveProcessTracker();
    const s1 = makeStrokeInCell('old1', 2, 3, 1000);
    const s2 = makeStrokeInCell('old2', 2, 3, 2000);
    tracker.recordErase([s1], CANVAS_W, CANVAS_H, 1_000);
    tracker.recordErase([s2], CANVAS_W, CANVAS_H, 2_000);

    const active = tracker.compileDigest({ now: 10_000 });
    expect(active.hasAnomaly).toBe(true);

    const expired = tracker.compileDigest({ now: 2_000 + TELEMETRY_ERASE_UNDO_WINDOW_MS + 1 });
    expect(expired.hotEraseUndoZones).toHaveLength(0);
    expect(expired.hasAnomaly).toBe(false);
    expect(expired.promptDigest).toBe('');
    expect(expired.cellHeatScores['C4']).toBe(0);
  });

  it('records thinking pauses exceeding 3 seconds and associates them with the landing cell of the next stroke', () => {
    const tracker = new CognitiveProcessTracker();
    // Stroke 1 ends at 1000ms
    tracker.recordStroke(makeStrokeInCell('p1', 0, 0, 1000), CANVAS_W, CANVAS_H, 1000);
    // Stroke 2 starts 4200ms later (points duration = 100ms, createdAt = 5300 -> start = 5200 -> gap = 4200ms) at D5 (col=3, row=4)
    const d5 = cellCenter(3, 4);
    const stroke2 = makeStrokeInCell('p2', 3, 4, 5300, {
      points: [
        { x: d5.x - 10, y: d5.y, pressure: 0.5, t: 1000 },
        { x: d5.x, y: d5.y, pressure: 0.5, t: 1050 },
        { x: d5.x + 10, y: d5.y, pressure: 0.5, t: 1100 },
      ],
    });
    tracker.recordStroke(stroke2, CANVAS_W, CANVAS_H, 5300);

    const digest = tracker.compileDigest({ now: 5300 });
    expect(digest.hasAnomaly).toBe(true);
    expect(digest.pauseHotZones).toEqual([{ cell: 'D5', durationMs: 4200 }]);
    expect(digest.promptDigest).toContain('思考停顿 D5(4.2s)');
    expect(digest.cellHeatScores['D5']).toBeGreaterThan(0.2);
  });

  it('ignores normal short inter-stroke gaps <= 3000ms', () => {
    const tracker = new CognitiveProcessTracker();
    tracker.recordStroke(makeStrokeInCell('g1', 0, 0, 1000), CANVAS_W, CANVAS_H, 1000);
    tracker.recordStroke(makeStrokeInCell('g2', 3, 4, 3550), CANVAS_W, CANVAS_H, 3550);

    const digest = tracker.compileDigest({ now: 3600 });
    expect(digest.pauseHotZones).toHaveLength(0);
    expect(digest.hasAnomaly).toBe(false);
  });

  it('detects sudden velocity deceleration / surge anomalies inside a hesitant stroke', () => {
    // E6 center: x=450, y=550
    const jitterStroke = makeStrokeInCell('k-jitter', 4, 5, 2000, {
      points: [
        { x: 410, y: 550, pressure: 0.5, t: 0 },
        { x: 430, y: 550, pressure: 0.5, t: 25 }, // 0.8 px/ms
        { x: 450, y: 550, pressure: 0.5, t: 45 }, // 1.0 px/ms
        { x: 452, y: 550, pressure: 0.5, t: 145 }, // sudden stall: 0.02 px/ms!
        { x: 488, y: 550, pressure: 0.5, t: 165 }, // sudden surge: 1.8 px/ms!
      ],
    });

    const anomalies = analyzeStrokeKinematics(jitterStroke, CANVAS_W, CANVAS_H, 2000);
    expect(anomalies.some((a) => a.cell === 'E6' && a.reason === 'speed-jitter')).toBe(true);

    const tracker = new CognitiveProcessTracker();
    tracker.recordStroke(jitterStroke, CANVAS_W, CANVAS_H, 2000);
    const digest = tracker.compileDigest({ now: 2000 });
    expect(digest.promptDigest).toContain('运笔抖动段 E6');
  });

  it('detects sharp stylus pressure spikes within a stroke', () => {
    const pressureStroke = makeStrokeInCell('k-press', 1, 2, 2000, {
      points: [
        { x: 120, y: 250, pressure: 0.25, t: 0 },
        { x: 140, y: 250, pressure: 0.28, t: 30 },
        { x: 160, y: 250, pressure: 0.86, t: 60 }, // +0.58 pressure jump!
        { x: 180, y: 250, pressure: 0.4, t: 90 }, // -0.46 pressure drop!
      ],
    });

    const tracker = new CognitiveProcessTracker();
    tracker.recordStroke(pressureStroke, CANVAS_W, CANVAS_H, 2000);
    const digest = tracker.compileDigest({ now: 2000 });
    expect(digest.hasAnomaly).toBe(true);
    expect(digest.kinematicHotZones[0]).toMatchObject({
      cell: 'B3',
      reason: 'pressure-spike',
    });
    expect(digest.promptDigest).toContain('运笔压感突变 B3');
  });

  it('maintains a rolling 3-stroke focus window discarding earlier cells', () => {
    const tracker = new CognitiveProcessTracker();
    tracker.recordStroke(makeStrokeInCell('r1', 0, 0, 1000), CANVAS_W, CANVAS_H, 1000); // A1 (evicted after 3 more)
    tracker.recordStroke(makeStrokeInCell('r2', 2, 3, 2000), CANVAS_W, CANVAS_H, 2000); // C4
    tracker.recordStroke(makeStrokeInCell('r3', 3, 4, 7000), CANVAS_W, CANVAS_H, 7000); // D5 (+pause so digest emits)
    tracker.recordStroke(makeStrokeInCell('r4', 4, 5, 8000), CANVAS_W, CANVAS_H, 8000); // E6

    const digest = tracker.compileDigest({ now: 8000 });
    expect(digest.recentFocusRange).toBe('C4–E6');
    expect(digest.promptDigest).toContain('近期修改集中在 C4–E6');
  });

  it('compiles a unified deterministic Chinese digest combining erase hotzones, pause, jitter, and focus span', () => {
    const snapshot = new CognitiveProcessTracker();
    // 3 erasures at C4 within 30s
    const c4 = makeStrokeInCell('u-c4', 2, 3, 1000);
    snapshot.recordErase([c4], CANVAS_W, CANVAS_H, 5000);
    snapshot.recordErase([c4], CANVAS_W, CANVAS_H, 7000);
    snapshot.recordErase([c4], CANVAS_W, CANVAS_H, 9000);
    // Anchor stroke then 4.2s thinking pause to D5
    snapshot.recordStroke(makeStrokeInCell('u-a', 2, 3, 10_000), CANVAS_W, CANVAS_H, 10_000);
    snapshot.recordStroke(
      makeStrokeInCell('u-b', 3, 4, 14_250),
      CANVAS_W,
      CANVAS_H,
      14_250,
    );
    // Jitter stroke at E6
    const e6Jitter = makeStrokeInCell('u-e6', 4, 5, 15_000, {
      points: [
        { x: 410, y: 550, pressure: 0.5, t: 0 },
        { x: 435, y: 550, pressure: 0.5, t: 25 },
        { x: 437, y: 550, pressure: 0.5, t: 150 },
        { x: 485, y: 550, pressure: 0.5, t: 175 },
      ],
    });
    snapshot.recordStroke(e6Jitter, CANVAS_W, CANVAS_H, 15_000);

    const compiled = compileTelemetryDigest(snapshot.getSnapshot(), { now: 15_500 });
    expect(compiled.promptDigest).toBe(
      '认知摩擦摘要：高频涂改热区 C4(擦除3次)、思考停顿 D5(4.2s)、运笔抖动段 E6；近期修改集中在 C4–E6',
    );
  });

  it('resets all telemetry buckets, heat scores, and pause baseline cleanly on reset()', () => {
    const tracker = new CognitiveProcessTracker();
    const s1 = makeStrokeInCell('x1', 2, 3, 1000);
    tracker.recordStroke(s1, CANVAS_W, CANVAS_H, 1000);
    tracker.recordErase([s1], CANVAS_W, CANVAS_H, 2000);
    tracker.recordErase([s1], CANVAS_W, CANVAS_H, 3000);
    expect(tracker.compileDigest({ now: 3500 }).hasAnomaly).toBe(true);

    tracker.reset();
    const clean = tracker.compileDigest({ now: 50_000 });
    expect(clean.hasAnomaly).toBe(false);
    expect(clean.promptDigest).toBe('');
    expect(clean.recentFocusRange).toBe('');
    expect(Object.values(clean.cellHeatScores).every((score) => score === 0)).toBe(true);

    // First stroke after reset at t=50000 must NOT record a fake pause relative to pre-reset timestamp
    tracker.recordStroke(makeStrokeInCell('x2', 4, 4, 50_000), CANVAS_W, CANVAS_H, 50_000);
    expect(tracker.compileDigest({ now: 50_000 }).pauseHotZones).toHaveLength(0);
  });
});
