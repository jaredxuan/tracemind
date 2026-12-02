import { computeBalancedTier } from '../ai/responseParser.ts';
import type {
  GuidanceMode,
  SocraticTier,
  TraceAnchorItem,
  TraceLabelItem,
  TracePathStep,
} from '../ai/types.ts';
import type { Stroke } from '../canvas/types.ts';
import {
  computeStrokeDirectionAlignment,
  extractReferenceSliceForDeviation,
} from './adaptiveGeometry.ts';
import { createHeadlessSvgGeometry } from './headlessSvgGeometry.ts';
import {
  evaluateSampledPointSets,
  normalizeDistanceToScore,
  resampleUserStrokes,
  sampleSvgReferencePaths,
  type DeviatedSegment,
  type ReferenceSamplePoint,
  type TraceEvaluationOptions,
} from './traceScorer.ts';

export { createHeadlessSvgGeometry } from './headlessSvgGeometry.ts';
export {
  computeStrokeDirectionAlignment,
  extractReferenceSliceForDeviation,
  mapTracePathsToGridCells,
} from './adaptiveGeometry.ts';

export type AdaptiveFeedbackTone = 'restraint' | 'escalate' | 'micro_drill' | 'complete' | 'info';

export type AdaptiveTriggerReason =
  | 'stroke-aligned'
  | 'repeated-deviation'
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
  readonly reason: 'repeated-deviation' | 'manual';
  readonly timestamp: number;
}

export interface AdaptiveControllerState {
  readonly guidanceMode: GuidanceMode;
  readonly unlockedTier: SocraticTier;
  readonly consecutiveDeviations: number;
  readonly lastEvaluatedStrokeId: string | null;
  readonly lastLocalFitScore: number | null;
  readonly activeFeedback: AdaptiveFeedback | null;
  readonly microDrillActive: boolean;
  readonly microDrillSegmentId: string | null;
  readonly microDrillPathD: string | null;
  readonly escalationHistory: readonly TierEscalationRecord[];
}

export interface TraceScanDisplaySlice {
  readonly visibleAnchors: readonly TraceAnchorItem[];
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
  /** Optional callout anchors used for closed-loop Socratic evaluation when `tracePaths` is empty. */
  readonly traceAnchors?: readonly TraceAnchorItem[];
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
): AdaptiveControllerState {
  return {
    guidanceMode,
    unlockedTier: guidanceMode === 'socratic' ? 1 : 3,
    consecutiveDeviations: 0,
    lastEvaluatedStrokeId: null,
    lastLocalFitScore: null,
    activeFeedback: null,
    microDrillActive: false,
    microDrillSegmentId: null,
    microDrillPathD: null,
    escalationHistory: [],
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
  traceAnchors: readonly TraceAnchorItem[] = [],
): TraceScanDisplaySlice {
  const tierHintsMap: Record<SocraticTier, string | null> = {
    1: null,
    2: null,
    3: null,
  };

  const hintBuckets: Record<SocraticTier, string[]> = { 1: [], 2: [], 3: [] };
  traceAnchors.forEach((anc, idx) => {
    const t = anc.tier ?? computeBalancedTier(idx, Math.max(1, traceAnchors.length));
    if (anc.hint && anc.hint.trim() && !hintBuckets[t].includes(anc.hint.trim())) {
      hintBuckets[t].push(anc.hint.trim());
    }
  });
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
    const maxAnchorTail = traceAnchors.reduce((m, a) => Math.max(m, a.stepIndex + 1), 0);
    return {
      visibleAnchors: traceAnchors,
      visiblePaths: tracePaths,
      visibleLabels: traceLabels,
      visibleStepCount: Math.max(tracePaths.length, maxTail, maxAnchorTail),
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

  const visibleAnchors: TraceAnchorItem[] = [];
  let unlinkedAnchorStepOffset = 0;
  traceAnchors.forEach((anc, idx) => {
    const tier =
      anc.tier ??
      (anc.stepIndex < tracePaths.length
        ? getEffectivePathTier(tracePaths[anc.stepIndex]!, anc.stepIndex, tracePaths.length)
        : computeBalancedTier(idx, Math.max(1, traceAnchors.length)));
    if (tier <= unlockedTier) {
      let remappedStep: number;
      if (anc.stepIndex < tracePaths.length) {
        if (originalToVisibleIdx.has(anc.stepIndex)) {
          remappedStep = originalToVisibleIdx.get(anc.stepIndex)!;
        } else {
          remappedStep = visiblePaths.length + unlinkedAnchorStepOffset;
          unlinkedAnchorStepOffset += 1;
        }
      } else {
        remappedStep = anc.stepIndex;
      }
      visibleAnchors.push({
        ...anc,
        tier,
        stepIndex: remappedStep,
      });
    } else if (nextAvailableTier === null || tier < nextAvailableTier) {
      nextAvailableTier = tier;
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
  const maxAnchorStep = visibleAnchors.reduce((maxVal, a) => Math.max(maxVal, a.stepIndex + 1), 0);
  const currentTierHint =
    tierHintsMap[unlockedTier] ??
    (unlockedTier >= 2 ? tierHintsMap[2] : null) ??
    tierHintsMap[1];

  return {
    visibleAnchors,
    visiblePaths,
    visibleLabels,
    visibleStepCount: Math.max(visiblePaths.length, maxTailStep, maxAnchorStep),
    unlockedTier,
    hiddenPathCount,
    hasMoreTiers: unlockedTier < 3 && (hiddenPathCount > 0 || nextAvailableTier !== null),
    nextAvailableTier: unlockedTier < 3 ? (nextAvailableTier ?? ((unlockedTier + 1) as SocraticTier)) : null,
    currentTierHint,
    tierHints: tierHintsMap,
  };
}

function evaluateAnchorOnlyStrokeStep(
  state: AdaptiveControllerState,
  latestStroke: Stroke,
  anchors: readonly TraceAnchorItem[],
  options: AdaptiveEvaluationOptions,
  now: number,
  consecutiveLimit: number,
): AdaptiveStepEvaluationResult {
  const maxTier = Math.min(3, state.unlockedTier + 1);
  const candidateAnchors = anchors.filter((anc, idx) => {
    const tier = anc.tier ?? computeBalancedTier(idx, Math.max(1, anchors.length));
    return tier <= maxTier;
  });

  if (candidateAnchors.length === 0) {
    return {
      nextState: {
        ...state,
        lastEvaluatedStrokeId: latestStroke.id,
      },
      aligned: false,
      didEscalate: false,
      localPrecisionScore: null,
      directionCosine: null,
    };
  }

  const sx = options.scaleX && options.scaleX > 0 ? options.scaleX : 1;
  const sy = options.scaleY && options.scaleY > 0 ? options.scaleY : 1;
  const resampledGroups = resampleUserStrokes([latestStroke], options.sampleStepPx, sx, sy);
  const probePoints =
    resampledGroups[0] && resampledGroups[0].length > 0
      ? resampledGroups[0]
      : latestStroke.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy }));

  if (probePoints.length === 0) {
    return {
      nextState: {
        ...state,
        lastEvaluatedStrokeId: latestStroke.id,
      },
      aligned: false,
      didEscalate: false,
      localPrecisionScore: null,
      directionCosine: null,
    };
  }

  let bestDistance = Infinity;
  let bestRadius = 36;
  for (const anc of candidateAnchors) {
    const ancRadius = Math.max(24, anc.radius ?? 36);
    for (const pt of probePoints) {
      const dist = Math.hypot(pt.x - anc.x, pt.y - anc.y);
      if (dist < bestDistance) {
        bestDistance = dist;
        bestRadius = ancRadius;
      }
    }
  }

  const tolerancePx = Math.max(bestRadius * 1.45, options.deviationThresholdPx ?? 24);
  const effectiveOffsetPx = Math.max(0, bestDistance - bestRadius * 0.45);
  const anchorFitScore = normalizeDistanceToScore(
    effectiveOffsetPx,
    options.scoreDecayPx,
    options.graceRadiusPx,
  );
  const isAligned = bestDistance <= tolerancePx;

  if (isAligned) {
    return {
      nextState: {
        ...state,
        consecutiveDeviations: 0,
        lastEvaluatedStrokeId: latestStroke.id,
        lastLocalFitScore: anchorFitScore,
        activeFeedback: {
          id: `adaptive-fb-${now}`,
          tone: 'restraint',
          title: '落笔契合当前引导锚区，继续自主推导',
          message:
            state.unlockedTier < 3
              ? '当前落笔位置落在关键锚点附近，保持自主探索（已克制剧透后续步骤）'
              : '落笔位置契合目标锚区，继续完成作答',
          triggerReason: 'stroke-aligned',
          timestamp: now,
        },
      },
      aligned: true,
      didEscalate: false,
      localPrecisionScore: anchorFitScore,
      directionCosine: null,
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
        lastLocalFitScore: anchorFitScore,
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
          title: `连续 ${nextConsecutive} 笔偏离关键锚区，已开启 Tier ${nextTier} 提示`,
          message:
            nextTier === 2
              ? '新的方向锚点与过渡线索已展开，可结合对应步骤卡继续推理'
              : '完整精解锚点与最终结论已展开，可直接核对或一键写入笔记',
          triggerReason: 'repeated-deviation',
          timestamp: now,
        },
      },
      aligned: false,
      didEscalate: true,
      localPrecisionScore: anchorFitScore,
      directionCosine: null,
    };
  }

  return {
    nextState: {
      ...state,
      consecutiveDeviations: nextConsecutive,
      lastEvaluatedStrokeId: latestStroke.id,
      lastLocalFitScore: anchorFitScore,
      activeFeedback: {
        id: `adaptive-fb-${now}`,
        tone: 'info',
        title: '这一笔落点偏离当前关键锚区',
        message:
          state.unlockedTier < 3
            ? '先对照编号锚点位置再试一笔；需要更多线索可点击「下一层提示」'
            : '请对照编号锚点与步骤详解调整思路或重画此笔',
        triggerReason: 'mild-deviation',
        timestamp: now,
      },
    },
    aligned: false,
    didEscalate: false,
    localPrecisionScore: anchorFitScore,
    directionCosine: null,
  };
}

/**
 * Evaluates a user's newly completed stroke against unlocked & next-tier reference paths (or callout anchors).
 * Enforces **smooth restraint** when aligned and **progressive awakening** when blocked.
 */
export function evaluateAdaptiveStrokeStep(
  state: AdaptiveControllerState,
  latestStroke: Stroke | null,
  tracePaths: readonly TracePathStep[],
  options: AdaptiveEvaluationOptions = {},
): AdaptiveStepEvaluationResult {
  const now = options.now ?? Date.now();
  const consecutiveLimit =
    options.consecutiveEscalateThreshold ?? DEFAULT_CONSECUTIVE_ESCALATE_THRESHOLD;

  if (state.guidanceMode !== 'socratic' || !latestStroke) {
    return {
      nextState: state,
      aligned: false,
      didEscalate: false,
      localPrecisionScore: null,
      directionCosine: null,
    };
  }

  if (tracePaths.length === 0) {
    const anchors = options.traceAnchors ?? [];
    if (anchors.length === 0) {
      return {
        nextState: state,
        aligned: false,
        didEscalate: false,
        localPrecisionScore: null,
        directionCosine: null,
      };
    }
    return evaluateAnchorOnlyStrokeStep(
      state,
      latestStroke,
      anchors,
      options,
      now,
      consecutiveLimit,
    );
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

  if (referencePoints.length === 0 || resampledGroups.length === 0) {
    return {
      nextState: {
        ...state,
        lastEvaluatedStrokeId: latestStroke.id,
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
