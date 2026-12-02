export {
  buildSvgPathFromPoints,
  evaluateAnchorZonePractice,
  evaluateSampledPointSets,
  evaluateTracing,
  normalizeDistanceToScore,
  resamplePolyline,
  resampleUserStrokes,
  sampleSvgReferencePaths,
  type AnchorZonePracticeEvaluation,
  type DeviatedSegment,
  type ReferenceSamplePoint,
  type ResampledUserPoint,
  type SvgGeometryLike,
  type TraceEvaluationOptions,
  type TraceScoreResult,
} from './traceScorer.ts';

export { createHeadlessSvgGeometry } from './headlessSvgGeometry.ts';

export {
  computeStrokeDirectionAlignment,
  createInitialAdaptiveState,
  escalateAdaptiveTier,
  evaluateAdaptiveStrokeStep,
  extractReferenceSliceForDeviation,
  mapTracePathsToGridCells,
  selectTraceForTier,
  setAdaptiveGuidanceMode,
  toggleAdaptiveMicroDrill,
  type AdaptiveControllerState,
  type AdaptiveEvaluationOptions,
  type AdaptiveFeedback,
  type AdaptiveFeedbackTone,
  type AdaptiveStepEvaluationResult,
  type AdaptiveTriggerReason,
  type TierEscalationRecord,
  type TraceScanDisplaySlice,
} from './adaptiveController.ts';
