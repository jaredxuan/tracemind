import type { GuidanceMode } from '../ai/types.ts';
import type { BoundingBox, Point } from '../canvas/types.ts';
import { pageToScreen, type ViewportState } from '../canvas/viewport.ts';
import {
  compileTelemetryDigest,
  type CognitiveProcessSnapshot,
  type CompiledTelemetryDigest,
  type CompileTelemetryOptions,
} from '../telemetry/processTracker.ts';
import { GRID_COLS, GRID_COLUMN_LABELS, GRID_ROWS } from './gridSnapshot.ts';

export const DEFAULT_MIN_LASSO_POINTS = 4;
export const DEFAULT_MIN_LASSO_SPAN_PX = 20;
export const DEFAULT_MIN_LASSO_PATH_LENGTH_PX = 44;

export interface InkFocusLassoOptions {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly telemetrySnapshot?: CognitiveProcessSnapshot | null;
  readonly telemetryOptions?: CompileTelemetryOptions;
  readonly minPoints?: number;
  readonly minSpanPx?: number;
  readonly minPathLengthPx?: number;
}

export interface InkFocusSelection {
  readonly id: string;
  readonly points: readonly Point[];
  readonly bounds: BoundingBox;
  readonly pathLengthPx: number;
  readonly gridRangeLabel: string;
  readonly coveredCells: readonly string[];
  readonly localTelemetry: CompiledTelemetryDigest;
  readonly localTelemetryDigest: string;
  readonly createdAt: number;
}

export interface InkFocusPopoverPosition {
  readonly left: number;
  readonly top: number;
  readonly placement: 'bottom' | 'top';
}

/**
 * Computes total polyline arc length of a focus lasso gesture in Page Space pixels.
 */
export function computeLassoPathLength(points: readonly Point[]): number {
  if (points.length < 2) {
    return 0;
  }
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/**
 * Computes canonical Page Space bounding box clamped strictly within `[0..canvasWidth, 0..canvasHeight]`.
 */
export function computeLassoBoundingBox(
  points: readonly Point[],
  canvasWidth: number,
  canvasHeight: number,
): BoundingBox {
  const safeW = Math.max(1, canvasWidth);
  const safeH = Math.max(1, canvasHeight);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pt of points) {
    const x = Math.max(0, Math.min(safeW, pt.x));
    const y = Math.max(0, Math.min(safeH, pt.y));
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  return { minX, minY, maxX, maxY };
}

function clampGridIndex(value: number, maxExclusive: number): number {
  return Math.max(0, Math.min(maxExclusive - 1, value));
}

/**
 * Maps a Page Space bounding box to the exact 10x10 reference grid (`A1-J10`) range label
 * (e.g. `"C3–F6"` or `"D4"`) and enumerates every cell covered inside `[minCol..maxCol] x [minRow..maxRow]`.
 */
export function mapBoundsToGridCells(
  bounds: BoundingBox,
  canvasWidth: number,
  canvasHeight: number,
): { readonly gridRangeLabel: string; readonly coveredCells: readonly string[] } {
  const safeW = Math.max(1, canvasWidth);
  const safeH = Math.max(1, canvasHeight);

  const minCol = clampGridIndex(
    Math.floor((Math.min(bounds.minX, bounds.maxX) / safeW) * GRID_COLS),
    GRID_COLS,
  );
  const maxCol = clampGridIndex(
    Math.floor((Math.max(bounds.minX, bounds.maxX) / safeW) * GRID_COLS),
    GRID_COLS,
  );
  const minRow = clampGridIndex(
    Math.floor((Math.min(bounds.minY, bounds.maxY) / safeH) * GRID_ROWS),
    GRID_ROWS,
  );
  const maxRow = clampGridIndex(
    Math.floor((Math.max(bounds.minY, bounds.maxY) / safeH) * GRID_ROWS),
    GRID_ROWS,
  );

  const coveredCells: string[] = [];
  for (let row = minRow; row <= maxRow; row += 1) {
    for (let col = minCol; col <= maxCol; col += 1) {
      const colChar = GRID_COLUMN_LABELS[col] ?? 'A';
      coveredCells.push(`${colChar}${row + 1}`);
    }
  }

  const startLabel = `${GRID_COLUMN_LABELS[minCol] ?? 'A'}${minRow + 1}`;
  const endLabel = `${GRID_COLUMN_LABELS[maxCol] ?? 'A'}${maxRow + 1}`;
  const gridRangeLabel = startLabel === endLabel ? startLabel : `${startLabel}–${endLabel}`;

  return {
    gridRangeLabel,
    coveredCells,
  };
}

/**
 * Extracts and compiles a 4D cognitive friction telemetry digest scoped strictly to
 * the grid cells inside the user's circled focus selection.
 */
export function extractLocalTelemetryDigest(
  snapshot: CognitiveProcessSnapshot | null | undefined,
  targetCells: readonly string[],
  options: CompileTelemetryOptions = {},
): CompiledTelemetryDigest {
  const cellSet = new Set(targetCells);
  if (!snapshot || cellSet.size === 0) {
    return compileTelemetryDigest(
      {
        frictionEvents: [],
        pauseEvents: [],
        kinematicAnomalies: [],
        recentFocusHistory: [],
        lastStrokeEndedAt: null,
      },
      options,
    );
  }

  const filteredSnapshot: CognitiveProcessSnapshot = {
    frictionEvents: snapshot.frictionEvents.filter((ev) => cellSet.has(ev.cell)),
    pauseEvents: snapshot.pauseEvents.filter((ev) => cellSet.has(ev.cell)),
    kinematicAnomalies: snapshot.kinematicAnomalies.filter((ev) => cellSet.has(ev.cell)),
    recentFocusHistory: snapshot.recentFocusHistory
      .map((entry) => ({
        ...entry,
        cells: entry.cells.filter((c) => cellSet.has(c)),
      }))
      .filter((entry) => entry.cells.length > 0),
    lastStrokeEndedAt: snapshot.lastStrokeEndedAt,
  };

  return compileTelemetryDigest(filteredSnapshot, options);
}

/**
 * Validates and compiles a user's lasso gesture into an `InkFocusSelection`.
 * Rejects micro-taps, single clicks, and tiny hand jitter (`null`) so casual clicks never trigger menus.
 */
export function analyzeInkFocusLasso(
  points: readonly Point[],
  options: InkFocusLassoOptions,
): InkFocusSelection | null {
  const minPoints = options.minPoints ?? DEFAULT_MIN_LASSO_POINTS;
  const minSpanPx = options.minSpanPx ?? DEFAULT_MIN_LASSO_SPAN_PX;
  const minPathLengthPx = options.minPathLengthPx ?? DEFAULT_MIN_LASSO_PATH_LENGTH_PX;

  if (points.length < minPoints) {
    return null;
  }

  const bounds = computeLassoBoundingBox(points, options.canvasWidth, options.canvasHeight);
  const spanW = bounds.maxX - bounds.minX;
  const spanH = bounds.maxY - bounds.minY;
  const maxSpan = Math.max(spanW, spanH);
  const pathLengthPx = computeLassoPathLength(points);

  // Reject tiny accidental clicks/jitters even if >4 pointer samples were sampled inside a tight spot
  if (maxSpan < 14 || (spanW < minSpanPx && spanH < minSpanPx) || pathLengthPx < minPathLengthPx) {
    return null;
  }

  const { gridRangeLabel, coveredCells } = mapBoundsToGridCells(
    bounds,
    options.canvasWidth,
    options.canvasHeight,
  );

  const localTelemetry = extractLocalTelemetryDigest(
    options.telemetrySnapshot,
    coveredCells,
    options.telemetryOptions,
  );

  const now = options.telemetryOptions?.now ?? Date.now();
  return {
    id: `ink-focus-${now}`,
    points: points.map((p) => ({
      x: Math.max(0, Math.min(options.canvasWidth, p.x)),
      y: Math.max(0, Math.min(options.canvasHeight, p.y)),
    })),
    bounds,
    pathLengthPx: Number(pathLengthPx.toFixed(1)),
    gridRangeLabel,
    coveredCells,
    localTelemetry,
    localTelemetryDigest: localTelemetry.promptDigest,
    createdAt: now,
  };
}

/**
 * Builds a deterministic zero-typing AI prompt scoped to the circled lasso area and local telemetry.
 */
export function buildInkFocusPrompt(params: {
  readonly gridRangeLabel: string;
  readonly bounds: BoundingBox;
  readonly guidanceMode: GuidanceMode;
  readonly localTelemetryDigest?: string;
}): string {
  const { gridRangeLabel, bounds, guidanceMode, localTelemetryDigest } = params;
  const boxCoords = `x=${Math.round(bounds.minX)}..${Math.round(bounds.maxX)}, y=${Math.round(bounds.minY)}..${Math.round(bounds.maxY)}`;
  const localNote = localTelemetryDigest?.trim()
    ? `该局部区域遥测信号：${localTelemetryDigest.trim()}。请优先针对其中涂改/停顿热点做出回应。`
    : '该局部暂无高频异常遥测，请结合周围几何或题干语境进行分析。';

  if (guidanceMode === 'socratic') {
    return `【墨水聚焦 · 苏格拉底启发 · 网格 ${gridRangeLabel}】用户使用聚焦笔圈选了局部区域 ${gridRangeLabel}（像素包围盒 ${boxCoords}）。${localNote}请严格围绕该圈选局部，按 Tier 1 -> Tier 2 -> Tier 3 输出渐进式辅助线索与启发问句，不要脱离选区泛泛作答。`;
  }

  return `【墨水聚焦 · 局部直接解析 · 网格 ${gridRangeLabel}】用户使用聚焦笔圈选了局部区域 ${gridRangeLabel}（像素包围盒 ${boxCoords}）。${localNote}请聚焦该局部区域，直接给出精准诊断并在选区附近空白处补充引线标注或辅助线解答（严禁重描原画）。`;
}

/**
 * Computes screen-space CSS `{ left, top }` for the compact floating focus action bar near the
 * lasso bounding box, accounting for viewport zoom/pan and clamping strictly inside screen margins.
 */
export function computeFocusPopoverPosition(
  bounds: BoundingBox,
  viewport: ViewportState,
  screenWidth: number,
  screenHeight: number,
  popoverWidth = 316,
  popoverHeight = 52,
): InkFocusPopoverPosition {
  const safeScreenW = Math.max(320, screenWidth);
  const safeScreenH = Math.max(240, screenHeight);
  const edgeMargin = 14;
  const bottomDockClearance = 132;

  const topLeftScreen = pageToScreen(bounds.minX, bounds.minY, viewport);
  const bottomRightScreen = pageToScreen(bounds.maxX, bounds.maxY, viewport);
  const centerX = (topLeftScreen.x + bottomRightScreen.x) * 0.5;

  const rawLeft = centerX - popoverWidth * 0.5;
  const left = Math.max(
    edgeMargin,
    Math.min(safeScreenW - popoverWidth - edgeMargin, Math.round(rawLeft)),
  );

  const belowTop = bottomRightScreen.y + 12;
  const maxAllowedBottomTop = safeScreenH - bottomDockClearance - popoverHeight;

  if (belowTop <= maxAllowedBottomTop) {
    return {
      left,
      top: Math.max(edgeMargin, Math.round(belowTop)),
      placement: 'bottom',
    };
  }

  const aboveTop = topLeftScreen.y - popoverHeight - 12;
  if (aboveTop >= 68) {
    return {
      left,
      top: Math.round(aboveTop),
      placement: 'top',
    };
  }

  return {
    left,
    top: Math.max(
      68,
      Math.min(safeScreenH - popoverHeight - edgeMargin, Math.round(maxAllowedBottomTop)),
    ),
    placement: 'bottom',
  };
}
