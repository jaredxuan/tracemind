import type { Stroke } from '../canvas/types.ts';
import { GRID_COLS, GRID_COLUMN_LABELS, GRID_ROWS } from '../vision/gridSnapshot.ts';
import { mapPointToGridCell } from '../vision/strokeSummary.ts';

export const TELEMETRY_ERASE_UNDO_WINDOW_MS = 30_000;
export const HIGH_FRICTION_ERASE_UNDO_COUNT = 2;
export const THINKING_PAUSE_THRESHOLD_MS = 3_000;
export const RECENT_FOCUS_WINDOW_SIZE = 3;

const MIN_SEGMENTS_FOR_KINEMATICS = 3;
const PRESSURE_SPIKE_THRESHOLD = 0.35;
const SUDDEN_DECEL_RATIO = 0.25;
const SUDDEN_SURGE_RATIO = 3.2;
const VELOCITY_CV_THRESHOLD = 0.65;
const MAX_STORED_EVENTS = 200;

export interface CellFrictionEvent {
  readonly cell: string;
  readonly kind: 'erase' | 'undo';
  readonly timestamp: number;
}

export interface PauseGapEvent {
  readonly cell: string;
  readonly durationMs: number;
  readonly timestamp: number;
}

export type KinematicAnomalyReason = 'speed-jitter' | 'pressure-spike';

export interface KinematicAnomalyEvent {
  readonly cell: string;
  readonly reason: KinematicAnomalyReason;
  readonly severity: number;
  readonly timestamp: number;
}

export interface RecentFocusEntry {
  readonly cells: readonly string[];
  readonly kind: 'stroke' | 'erase' | 'undo';
  readonly timestamp: number;
}

export interface CognitiveProcessSnapshot {
  readonly frictionEvents: readonly CellFrictionEvent[];
  readonly pauseEvents: readonly PauseGapEvent[];
  readonly kinematicAnomalies: readonly KinematicAnomalyEvent[];
  readonly recentFocusHistory: readonly RecentFocusEntry[];
  readonly lastStrokeEndedAt: number | null;
}

export interface HotEraseUndoZone {
  readonly cell: string;
  readonly eraseCount: number;
  readonly undoCount: number;
  readonly totalCount: number;
}

export interface PauseHotZone {
  readonly cell: string;
  readonly durationMs: number;
}

export interface KinematicHotZone {
  readonly cell: string;
  readonly reason: KinematicAnomalyReason;
  readonly severity: number;
  readonly count: number;
}

export interface CompileTelemetryOptions {
  readonly now?: number;
  readonly eraseUndoWindowMs?: number;
  readonly highFrictionThreshold?: number;
  readonly pauseThresholdMs?: number;
}

export interface CompiledTelemetryDigest {
  readonly cellHeatScores: Record<string, number>;
  readonly hotEraseUndoZones: readonly HotEraseUndoZone[];
  readonly pauseHotZones: readonly PauseHotZone[];
  readonly kinematicHotZones: readonly KinematicHotZone[];
  readonly recentFocusRange: string;
  readonly hasAnomaly: boolean;
  readonly promptDigest: string;
}

export function getAllGridCellLabels(): string[] {
  const labels: string[] = [];
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      const colLabel = GRID_COLUMN_LABELS[col] ?? String(col + 1);
      labels.push(`${colLabel}${row + 1}`);
    }
  }
  return labels;
}

export function parseGridCellCoords(
  cell: string,
): { readonly col: number; readonly row: number } | null {
  const match = /^([A-J])(\d{1,2})$/.exec(cell.trim().toUpperCase());
  if (!match) return null;
  const col = GRID_COLUMN_LABELS.indexOf(
    match[1] as (typeof GRID_COLUMN_LABELS)[number],
  );
  const row = Number(match[2]) - 1;
  if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) {
    return null;
  }
  return { col, row };
}

function compareGridCells(a: string, b: string): number {
  const pa = parseGridCellCoords(a);
  const pb = parseGridCellCoords(b);
  if (!pa && !pb) return a.localeCompare(b);
  if (!pa) return 1;
  if (!pb) return -1;
  if (pa.row !== pb.row) return pa.row - pb.row;
  return pa.col - pb.col;
}

export function formatGridCellRange(cells: readonly string[]): string {
  let minCol = Infinity;
  let minRow = Infinity;
  let maxCol = -Infinity;
  let maxRow = -Infinity;

  for (const cell of cells) {
    const parsed = parseGridCellCoords(cell);
    if (!parsed) continue;
    if (parsed.col < minCol) minCol = parsed.col;
    if (parsed.row < minRow) minRow = parsed.row;
    if (parsed.col > maxCol) maxCol = parsed.col;
    if (parsed.row > maxRow) maxRow = parsed.row;
  }

  if (!Number.isFinite(minCol) || !Number.isFinite(minRow)) {
    return '';
  }

  const startLabel = `${GRID_COLUMN_LABELS[minCol] ?? 'A'}${minRow + 1}`;
  if (minCol === maxCol && minRow === maxRow) {
    return startLabel;
  }
  const endLabel = `${GRID_COLUMN_LABELS[maxCol] ?? 'A'}${maxRow + 1}`;
  return `${startLabel}–${endLabel}`;
}

export function resolveStrokeGridCells(
  stroke: Stroke,
  canvasWidth: number,
  canvasHeight: number,
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  for (const pt of stroke.points) {
    const cell = mapPointToGridCell(pt.x, pt.y, canvasWidth, canvasHeight);
    if (!seen.has(cell)) {
      seen.add(cell);
      ordered.push(cell);
    }
  }

  if (stroke.textAnnotation) {
    const cell = mapPointToGridCell(
      stroke.textAnnotation.x,
      stroke.textAnnotation.y,
      canvasWidth,
      canvasHeight,
    );
    if (!seen.has(cell)) {
      seen.add(cell);
      ordered.push(cell);
    }
  }

  return ordered;
}

export function analyzeStrokeKinematics(
  stroke: Stroke,
  canvasWidth: number,
  canvasHeight: number,
  timestamp: number,
): KinematicAnomalyEvent[] {
  if (stroke.textAnnotation || stroke.points.length <= MIN_SEGMENTS_FOR_KINEMATICS) {
    return [];
  }

  const segments: Array<{
    readonly speed: number;
    readonly midX: number;
    readonly midY: number;
    readonly pressureDelta: number;
  }> = [];

  for (let i = 1; i < stroke.points.length; i += 1) {
    const prev = stroke.points[i - 1]!;
    const curr = stroke.points[i]!;
    const dt = curr.t - prev.t;
    const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const speed = dt > 0 ? dist / dt : 0;
    segments.push({
      speed,
      midX: (prev.x + curr.x) / 2,
      midY: (prev.y + curr.y) / 2,
      pressureDelta: Math.abs(curr.pressure - prev.pressure),
    });
  }

  if (segments.length < MIN_SEGMENTS_FOR_KINEMATICS) {
    return [];
  }

  let speedSum = 0;
  let maxSpeed = 0;
  for (const seg of segments) {
    speedSum += seg.speed;
    if (seg.speed > maxSpeed) maxSpeed = seg.speed;
  }
  const meanSpeed = speedSum / segments.length;

  let varianceSum = 0;
  for (const seg of segments) {
    const diff = seg.speed - meanSpeed;
    varianceSum += diff * diff;
  }
  const stdSpeed = Math.sqrt(varianceSum / segments.length);
  const speedCv = meanSpeed > 0.05 ? stdSpeed / meanSpeed : 0;

  const detectedByCell = new Map<string, KinematicAnomalyEvent>();

  const recordCellAnomaly = (
    x: number,
    y: number,
    reason: KinematicAnomalyReason,
    severity: number,
  ) => {
    const cell = mapPointToGridCell(x, y, canvasWidth, canvasHeight);
    const clampedSeverity = Math.max(0.1, Math.min(1, severity));
    const existing = detectedByCell.get(cell);
    if (!existing || clampedSeverity > existing.severity) {
      detectedByCell.set(cell, {
        cell,
        reason,
        severity: clampedSeverity,
        timestamp,
      });
    }
  };

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    if (seg.pressureDelta >= PRESSURE_SPIKE_THRESHOLD) {
      recordCellAnomaly(
        seg.midX,
        seg.midY,
        'pressure-spike',
        Math.min(1, seg.pressureDelta / 0.65),
      );
    }

    if (i > 0) {
      const prevSpeed = segments[i - 1]!.speed;
      const suddenDecel = prevSpeed >= 0.35 && seg.speed <= prevSpeed * SUDDEN_DECEL_RATIO;
      const suddenSurge = prevSpeed >= 0.08 && seg.speed >= prevSpeed * SUDDEN_SURGE_RATIO;

      if (suddenDecel || suddenSurge) {
        const ratioSeverity = suddenDecel
          ? Math.min(1, (1 - seg.speed / Math.max(0.01, prevSpeed)) * 0.9)
          : Math.min(1, (seg.speed / Math.max(0.01, prevSpeed)) / 5);
        recordCellAnomaly(seg.midX, seg.midY, 'speed-jitter', ratioSeverity);
      }
    }
  }

  // Flag stroke-wide erratic velocity CV if localized jumps did not already trigger
  if (
    detectedByCell.size === 0 &&
    speedCv >= VELOCITY_CV_THRESHOLD &&
    maxSpeed >= 0.35
  ) {
    let peakIdx = 0;
    let peakDeviation = -1;
    for (let i = 0; i < segments.length; i += 1) {
      const dev = Math.abs(segments[i]!.speed - meanSpeed);
      if (dev > peakDeviation) {
        peakDeviation = dev;
        peakIdx = i;
      }
    }
    const targetSeg = segments[peakIdx]!;
    recordCellAnomaly(
      targetSeg.midX,
      targetSeg.midY,
      'speed-jitter',
      Math.min(1, speedCv / 1.25),
    );
  }

  return Array.from(detectedByCell.values());
}

export function createEmptyCognitiveSnapshot(): CognitiveProcessSnapshot {
  return {
    frictionEvents: [],
    pauseEvents: [],
    kinematicAnomalies: [],
    recentFocusHistory: [],
    lastStrokeEndedAt: null,
  };
}

function resolveSnapshotNow(snapshot: CognitiveProcessSnapshot): number {
  let latest = snapshot.lastStrokeEndedAt ?? 0;
  for (const ev of snapshot.frictionEvents) {
    if (ev.timestamp > latest) latest = ev.timestamp;
  }
  for (const ev of snapshot.pauseEvents) {
    if (ev.timestamp > latest) latest = ev.timestamp;
  }
  for (const ev of snapshot.kinematicAnomalies) {
    if (ev.timestamp > latest) latest = ev.timestamp;
  }
  for (const ev of snapshot.recentFocusHistory) {
    if (ev.timestamp > latest) latest = ev.timestamp;
  }
  return latest;
}

function formatHotEraseUndoLabel(zone: HotEraseUndoZone): string {
  const details: string[] = [];
  if (zone.eraseCount > 0) {
    details.push(`擦除${zone.eraseCount}次`);
  }
  if (zone.undoCount > 0) {
    details.push(`撤回${zone.undoCount}次`);
  }
  return `${zone.cell}(${details.join('/')})`;
}

/**
 * Pure compiler that turns raw 4D session events into:
 * - Normalized `[0..1]` per-cell thermal heat scores (`A1–J10`)
 * - Deterministic Chinese prompt context digest (empty string when no friction anomalies exist)
 */
export function compileTelemetryDigest(
  snapshot: CognitiveProcessSnapshot,
  options?: CompileTelemetryOptions,
): CompiledTelemetryDigest {
  const now = options?.now ?? resolveSnapshotNow(snapshot);
  const windowMs = options?.eraseUndoWindowMs ?? TELEMETRY_ERASE_UNDO_WINDOW_MS;
  const highFrictionThreshold =
    options?.highFrictionThreshold ?? HIGH_FRICTION_ERASE_UNDO_COUNT;
  const pauseThresholdMs = options?.pauseThresholdMs ?? THINKING_PAUSE_THRESHOLD_MS;

  const eraseCounts = new Map<string, number>();
  const undoCounts = new Map<string, number>();

  for (const ev of snapshot.frictionEvents) {
    if (ev.timestamp > now || ev.timestamp < now - windowMs) {
      continue;
    }
    if (ev.kind === 'erase') {
      eraseCounts.set(ev.cell, (eraseCounts.get(ev.cell) ?? 0) + 1);
    } else {
      undoCounts.set(ev.cell, (undoCounts.get(ev.cell) ?? 0) + 1);
    }
  }

  const allTouchedFrictionCells = new Set<string>([
    ...eraseCounts.keys(),
    ...undoCounts.keys(),
  ]);
  const hotEraseUndoZones: HotEraseUndoZone[] = [];

  for (const cell of allTouchedFrictionCells) {
    const eraseCount = eraseCounts.get(cell) ?? 0;
    const undoCount = undoCounts.get(cell) ?? 0;
    const totalCount = eraseCount + undoCount;
    if (totalCount >= highFrictionThreshold) {
      hotEraseUndoZones.push({ cell, eraseCount, undoCount, totalCount });
    }
  }
  hotEraseUndoZones.sort((a, b) =>
    b.totalCount !== a.totalCount
      ? b.totalCount - a.totalCount
      : compareGridCells(a.cell, b.cell),
  );

  const pauseMaxByCell = new Map<string, number>();
  for (const pause of snapshot.pauseEvents) {
    if (pause.durationMs <= pauseThresholdMs) continue;
    const prev = pauseMaxByCell.get(pause.cell) ?? 0;
    if (pause.durationMs > prev) {
      pauseMaxByCell.set(pause.cell, pause.durationMs);
    }
  }
  const pauseHotZones: PauseHotZone[] = Array.from(pauseMaxByCell.entries())
    .map(([cell, durationMs]) => ({ cell, durationMs }))
    .sort((a, b) =>
      b.durationMs !== a.durationMs
        ? b.durationMs - a.durationMs
        : compareGridCells(a.cell, b.cell),
    );

  const kinematicAggByCell = new Map<
    string,
    { reason: KinematicAnomalyReason; severity: number; count: number }
  >();
  for (const anom of snapshot.kinematicAnomalies) {
    const prev = kinematicAggByCell.get(anom.cell);
    if (!prev) {
      kinematicAggByCell.set(anom.cell, {
        reason: anom.reason,
        severity: anom.severity,
        count: 1,
      });
    } else {
      kinematicAggByCell.set(anom.cell, {
        reason: anom.severity >= prev.severity ? anom.reason : prev.reason,
        severity: Math.max(prev.severity, anom.severity),
        count: prev.count + 1,
      });
    }
  }
  const kinematicHotZones: KinematicHotZone[] = Array.from(
    kinematicAggByCell.entries(),
  )
    .map(([cell, agg]) => ({
      cell,
      reason: agg.reason,
      severity: agg.severity,
      count: agg.count,
    }))
    .sort((a, b) =>
      b.severity !== a.severity
        ? b.severity - a.severity
        : compareGridCells(a.cell, b.cell),
    );

  // Normalized 0~1 heat map across all A1-J10 cells
  const cellHeatScores: Record<string, number> = {};
  for (const cell of getAllGridCellLabels()) {
    const frictionCount =
      (eraseCounts.get(cell) ?? 0) + (undoCounts.get(cell) ?? 0);
    const eraseHeat =
      frictionCount >= highFrictionThreshold
        ? Math.min(1, 0.55 + (frictionCount - highFrictionThreshold) * 0.2)
        : frictionCount === 1
          ? 0.2
          : 0;

    const pauseMs = pauseMaxByCell.get(cell) ?? 0;
    const pauseHeat =
      pauseMs > pauseThresholdMs
        ? Math.min(0.85, 0.35 + ((pauseMs - pauseThresholdMs) / 6000) * 0.45)
        : 0;

    const kinematic = kinematicAggByCell.get(cell);
    const kinematicHeat = kinematic
      ? Math.min(0.85, 0.35 + kinematic.severity * 0.45)
      : 0;

    const combined = Math.min(
      1,
      eraseHeat + pauseHeat * 0.7 + kinematicHeat * 0.7,
    );
    cellHeatScores[cell] = combined > 0 ? Number(combined.toFixed(3)) : 0;
  }

  const recentCells = snapshot.recentFocusHistory
    .slice(-RECENT_FOCUS_WINDOW_SIZE)
    .flatMap((entry) => entry.cells);
  const recentFocusRange = formatGridCellRange(recentCells);

  const hasAnomaly =
    hotEraseUndoZones.length > 0 ||
    pauseHotZones.length > 0 ||
    kinematicHotZones.length > 0;

  if (!hasAnomaly) {
    return {
      cellHeatScores,
      hotEraseUndoZones,
      pauseHotZones,
      kinematicHotZones,
      recentFocusRange,
      hasAnomaly: false,
      promptDigest: '',
    };
  }

  const digestParts: string[] = [];
  if (hotEraseUndoZones.length > 0) {
    const topZones = hotEraseUndoZones.slice(0, 3).map(formatHotEraseUndoLabel);
    digestParts.push(`高频涂改热区 ${topZones.join('、')}`);
  }
  if (pauseHotZones.length > 0) {
    const topPauses = pauseHotZones
      .slice(0, 2)
      .map((p) => `${p.cell}(${(p.durationMs / 1000).toFixed(1)}s)`);
    digestParts.push(`思考停顿 ${topPauses.join('、')}`);
  }
  if (kinematicHotZones.length > 0) {
    const topKinematics = kinematicHotZones
      .slice(0, 2)
      .map((k) =>
        k.reason === 'pressure-spike'
          ? `运笔压感突变 ${k.cell}`
          : `运笔抖动段 ${k.cell}`,
      );
    digestParts.push(topKinematics.join('、'));
  }

  const focusSuffix = recentFocusRange ? `；近期修改集中在 ${recentFocusRange}` : '';
  const promptDigest = `认知摩擦摘要：${digestParts.join('、')}${focusSuffix}`;

  return {
    cellHeatScores,
    hotEraseUndoZones,
    pauseHotZones,
    kinematicHotZones,
    recentFocusRange,
    hasAnomaly: true,
    promptDigest,
  };
}

function appendBounded<T>(items: T[], additions: readonly T[], limit = MAX_STORED_EVENTS): T[] {
  const merged = [...items, ...additions];
  return merged.length > limit ? merged.slice(merged.length - limit) : merged;
}

/**
 * Stateful in-memory session tracker for 4D cognitive friction signals on a canvas page.
 * Keeps zero dependency on React/IndexedDB and delegates synthesis to pure `compileTelemetryDigest`.
 */
export class CognitiveProcessTracker {
  private frictionEvents: CellFrictionEvent[] = [];
  private pauseEvents: PauseGapEvent[] = [];
  private kinematicAnomalies: KinematicAnomalyEvent[] = [];
  private recentFocusHistory: RecentFocusEntry[] = [];
  private lastStrokeEndedAt: number | null = null;

  constructor(snapshot?: CognitiveProcessSnapshot) {
    if (snapshot) {
      this.frictionEvents = [...snapshot.frictionEvents];
      this.pauseEvents = [...snapshot.pauseEvents];
      this.kinematicAnomalies = [...snapshot.kinematicAnomalies];
      this.recentFocusHistory = [...snapshot.recentFocusHistory];
      this.lastStrokeEndedAt = snapshot.lastStrokeEndedAt;
    }
  }

  reset(): void {
    this.frictionEvents = [];
    this.pauseEvents = [];
    this.kinematicAnomalies = [];
    this.recentFocusHistory = [];
    this.lastStrokeEndedAt = null;
  }

  getSnapshot(): CognitiveProcessSnapshot {
    return {
      frictionEvents: [...this.frictionEvents],
      pauseEvents: [...this.pauseEvents],
      kinematicAnomalies: [...this.kinematicAnomalies],
      recentFocusHistory: [...this.recentFocusHistory],
      lastStrokeEndedAt: this.lastStrokeEndedAt,
    };
  }

  recordStroke(
    stroke: Stroke,
    canvasWidth: number,
    canvasHeight: number,
    timestamp = stroke.createdAt,
  ): void {
    const cells = resolveStrokeGridCells(stroke, canvasWidth, canvasHeight);
    if (cells.length === 0) return;

    const firstPt = stroke.points[0];
    const lastPt = stroke.points[stroke.points.length - 1];
    const rawDurationMs =
      firstPt && lastPt ? Math.max(0, lastPt.t - firstPt.t) : 0;
    const boundedDurationMs = rawDurationMs <= 600_000 ? rawDurationMs : 0;
    const strokeStartAt = timestamp - boundedDurationMs;

    if (this.lastStrokeEndedAt !== null) {
      const pauseMs = strokeStartAt - this.lastStrokeEndedAt;
      if (pauseMs > THINKING_PAUSE_THRESHOLD_MS) {
        const landingCell = firstPt
          ? mapPointToGridCell(firstPt.x, firstPt.y, canvasWidth, canvasHeight)
          : cells[0]!;
        this.pauseEvents = appendBounded(this.pauseEvents, [
          {
            cell: landingCell,
            durationMs: pauseMs,
            timestamp,
          },
        ]);
      }
    }
    this.lastStrokeEndedAt = timestamp;

    const anomalies = analyzeStrokeKinematics(
      stroke,
      canvasWidth,
      canvasHeight,
      timestamp,
    );
    if (anomalies.length > 0) {
      this.kinematicAnomalies = appendBounded(this.kinematicAnomalies, anomalies);
    }

    this.recentFocusHistory = appendBounded(
      this.recentFocusHistory,
      [{ cells, kind: 'stroke', timestamp }],
      RECENT_FOCUS_WINDOW_SIZE,
    );
  }

  recordErase(
    strokes: readonly Stroke[],
    canvasWidth: number,
    canvasHeight: number,
    timestamp = Date.now(),
  ): void {
    this.recordRemoval('erase', strokes, canvasWidth, canvasHeight, timestamp);
  }

  recordUndo(
    strokes: readonly Stroke[],
    canvasWidth: number,
    canvasHeight: number,
    timestamp = Date.now(),
  ): void {
    this.recordRemoval('undo', strokes, canvasWidth, canvasHeight, timestamp);
  }

  compileDigest(options?: CompileTelemetryOptions): CompiledTelemetryDigest {
    return compileTelemetryDigest(this.getSnapshot(), options);
  }

  private recordRemoval(
    kind: 'erase' | 'undo',
    strokes: readonly Stroke[],
    canvasWidth: number,
    canvasHeight: number,
    timestamp: number,
  ): void {
    if (strokes.length === 0) return;

    const events: CellFrictionEvent[] = [];
    const focusCells: string[] = [];
    const focusSeen = new Set<string>();

    for (const stroke of strokes) {
      const cells = resolveStrokeGridCells(stroke, canvasWidth, canvasHeight);
      for (const cell of cells) {
        events.push({ cell, kind, timestamp });
        if (!focusSeen.has(cell)) {
          focusSeen.add(cell);
          focusCells.push(cell);
        }
      }
    }

    if (events.length > 0) {
      this.frictionEvents = appendBounded(this.frictionEvents, events);
    }
    if (focusCells.length > 0) {
      this.recentFocusHistory = appendBounded(
        this.recentFocusHistory,
        [{ cells: focusCells, kind, timestamp }],
        RECENT_FOCUS_WINDOW_SIZE,
      );
    }
  }
}
