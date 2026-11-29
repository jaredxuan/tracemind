import { describe, expect, it } from 'vitest';
import type { Point } from '../../canvas/types.ts';
import type { CognitiveProcessSnapshot } from '../../telemetry/processTracker.ts';
import {
  analyzeInkFocusLasso,
  buildInkFocusPrompt,
  computeFocusPopoverPosition,
  computeLassoBoundingBox,
  computeLassoPathLength,
  extractLocalTelemetryDigest,
  mapBoundsToGridCells,
} from '../inkFocus.ts';

function makeCirclePoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  steps = 20,
): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    pts.push({
      x: cx + rx * Math.cos(theta),
      y: cy + ry * Math.sin(theta),
    });
  }
  return pts;
}

describe('Ink-as-Prompt Focus Lasso (inkFocus.ts)', () => {
  it('computes and clamps canonical bounding box across 1280x720 page space', () => {
    const bounds = computeLassoBoundingBox(
      [
        { x: -30, y: 150 },
        { x: 640, y: -15 },
        { x: 1400, y: 500 },
        { x: 260, y: 800 },
      ],
      1280,
      720,
    );

    expect(bounds).toEqual({
      minX: 0,
      minY: 0,
      maxX: 1280,
      maxY: 720,
    });
  });

  it('maps page bounding boxes precisely to A1-J10 grid ranges and covered cell lists', () => {
    // Columns 0..9 each 128px (A:0..128, B:128..256, C:256..384, D:384..512, E:512..640, F:640..768)
    // Rows 0..9 each 72px (row1:0..72, row2:72..144, row3:144..216 ... row6:360..432)
    const multiCell = mapBoundsToGridCells(
      { minX: 280, minY: 160, maxX: 700, maxY: 400 },
      1280,
      720,
    );
    expect(multiCell.gridRangeLabel).toBe('C3–F6');
    expect(multiCell.coveredCells).toContain('C3');
    expect(multiCell.coveredCells).toContain('D4');
    expect(multiCell.coveredCells).toContain('F6');
    expect(multiCell.coveredCells).toHaveLength(16); // 4 cols (C,D,E,F) * 4 rows (3,4,5,6)

    const singleCell = mapBoundsToGridCells(
      { minX: 400, minY: 225, maxX: 460, maxY: 270 },
      1280,
      720,
    );
    expect(singleCell.gridRangeLabel).toBe('D4');
    expect(singleCell.coveredCells).toEqual(['D4']);
  });

  it('filters out tiny accidental taps and micro-jitter gestures without popping menu', () => {
    // 1. Too few points
    expect(
      analyzeInkFocusLasso(
        [
          { x: 300, y: 300 },
          { x: 310, y: 310 },
        ],
        { canvasWidth: 1280, canvasHeight: 720 },
      ),
    ).toBeNull();

    // 2. Many jitter points inside an 8x8px dot (total length < threshold / tiny span)
    const jitterDot: Point[] = [];
    for (let i = 0; i < 12; i += 1) {
      jitterDot.push({ x: 300 + (i % 4) * 2, y: 300 + ((i + 1) % 3) * 2 });
    }
    expect(
      analyzeInkFocusLasso(jitterDot, { canvasWidth: 1280, canvasHeight: 720 }),
    ).toBeNull();

    // 3. Tiny short straight twitch (<44px path length)
    expect(
      analyzeInkFocusLasso(
        [
          { x: 300, y: 300 },
          { x: 308, y: 304 },
          { x: 315, y: 309 },
          { x: 322, y: 312 },
        ],
        { canvasWidth: 1280, canvasHeight: 720 },
      ),
    ).toBeNull();
  });

  it('extracts strictly scoped 4D cognitive friction subset for the circled cells only', () => {
    const now = 50_000;
    const globalSnapshot: CognitiveProcessSnapshot = {
      frictionEvents: [
        { cell: 'D4', kind: 'erase', timestamp: now - 4000 },
        { cell: 'D4', kind: 'erase', timestamp: now - 2000 },
        // Outside selection in corner H8
        { cell: 'H8', kind: 'erase', timestamp: now - 3000 },
        { cell: 'H8', kind: 'undo', timestamp: now - 1000 },
      ],
      pauseEvents: [
        { cell: 'E4', durationMs: 4200, timestamp: now - 2500 },
        { cell: 'A1', durationMs: 5800, timestamp: now - 1500 },
      ],
      kinematicAnomalies: [
        { cell: 'D5', reason: 'speed-jitter', severity: 0.78, timestamp: now - 1200 },
        { cell: 'J10', reason: 'pressure-spike', severity: 0.9, timestamp: now - 800 },
      ],
      recentFocusHistory: [
        { cells: ['H8'], kind: 'erase', timestamp: now - 3000 },
        { cells: ['D4', 'E4'], kind: 'stroke', timestamp: now - 2000 },
      ],
      lastStrokeEndedAt: now - 800,
    };

    // Valid oval centered over D4–E5
    const lassoPts = makeCirclePoints(520, 310, 95, 70);
    expect(computeLassoPathLength(lassoPts)).toBeGreaterThan(200);

    const selection = analyzeInkFocusLasso(lassoPts, {
      canvasWidth: 1280,
      canvasHeight: 720,
      telemetrySnapshot: globalSnapshot,
      telemetryOptions: { now },
    });

    expect(selection).not.toBeNull();
    expect(selection!.coveredCells).toContain('D4');
    expect(selection!.localTelemetry.hasAnomaly).toBe(true);
    expect(selection!.localTelemetryDigest).toContain('D4');
    expect(selection!.localTelemetryDigest).toContain('E4');
    expect(selection!.localTelemetryDigest).not.toContain('H8');
    expect(selection!.localTelemetryDigest).not.toContain('A1');
    expect(selection!.localTelemetryDigest).not.toContain('J10');

    // Selecting clean empty region yields empty local digest
    const emptyDigest = extractLocalTelemetryDigest(globalSnapshot, ['B2', 'B3'], { now });
    expect(emptyDigest.hasAnomaly).toBe(false);
    expect(emptyDigest.promptDigest).toBe('');
  });

  it('builds distinct Socratic vs direct zero-typing prompts and keeps popover inside viewport edges', () => {
    const socraticPrompt = buildInkFocusPrompt({
      gridRangeLabel: 'C3–F6',
      bounds: { minX: 260, minY: 160, maxX: 700, maxY: 420 },
      guidanceMode: 'socratic',
      localTelemetryDigest: '认知摩擦摘要：高频涂改热区 D4(擦除2次)',
    });
    expect(socraticPrompt).toContain('苏格拉底启发');
    expect(socraticPrompt).toContain('Tier 1 -> Tier 2 -> Tier 3');
    expect(socraticPrompt).toContain('C3–F6');
    expect(socraticPrompt).toContain('D4(擦除2次)');

    const directPrompt = buildInkFocusPrompt({
      gridRangeLabel: 'C3–F6',
      bounds: { minX: 260, minY: 160, maxX: 700, maxY: 420 },
      guidanceMode: 'standard',
    });
    expect(directPrompt).toContain('局部直接解析');
    expect(directPrompt).toContain('严禁重描原画');

    // Bottom edge zoomed-in bounds should automatically flip upward and clamp X safely within screen
    const posBottomEdge = computeFocusPopoverPosition(
      { minX: 560, minY: 320, maxX: 640, maxY: 350 },
      { scale: 2, offsetX: -120, offsetY: 10 },
      1280,
      720,
      340,
      48,
    );
    expect(posBottomEdge.left).toBeGreaterThanOrEqual(14);
    expect(posBottomEdge.left + 340).toBeLessThanOrEqual(1280 - 14);
    expect(posBottomEdge.placement).toBe('top');
    expect(posBottomEdge.top).toBeGreaterThanOrEqual(68);
  });
});
