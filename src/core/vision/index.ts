export {
  GRID_COLS,
  GRID_COLUMN_LABELS,
  GRID_ROWS,
  captureGridSnapshot,
  computeGridMetrics,
  drawReferenceRulerGrid,
  type CaptureGridSnapshotOptions,
  type GridCell,
  type GridMetrics,
  type GridSnapshotResult,
  type GridTick,
} from './gridSnapshot.ts';
export {
  buildStrokeGeometrySummary,
  classifyStrokeShape,
  mapPointToGridCell,
  simplifyPolylineRDP,
  type BuildStrokeSummaryOptions,
  type CanvasGeometrySummary,
  type RecognizedStrokeShape,
  type SpatialVertexJunction,
  type StrokeGeometryDescriptor,
} from './strokeSummary.ts';
