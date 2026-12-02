import { describe, expect, it } from 'vitest';
import { computeMicroDrillSweepDurationMs } from '../../../components/TraceLayer.tsx';
import { computeStrokeBoundingBox } from '../../canvas/eraser.ts';
import type { Stroke, StrokePoint } from '../../canvas/types.ts';
import { buildSocraticDemoPreset } from '../../demo/socraticDemoPreset.ts';
import type { TraceAnchorItem, TraceLabelItem, TracePathStep } from '../../ai/types.ts';
import {
  computeStrokeDirectionAlignment,
  createHeadlessSvgGeometry,
  createInitialAdaptiveState,
  escalateAdaptiveTier,
  evaluateAdaptiveStrokeStep,
  extractReferenceSliceForDeviation,
  selectTraceForTier,
  setAdaptiveGuidanceMode,
  toggleAdaptiveMicroDrill,
} from '../adaptiveController.ts';
import { evaluateTracing, sampleSvgReferencePaths } from '../traceScorer.ts';

function makeLineStroke(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  createdAt = 1000,
): Stroke {
  const pts: StrokePoint[] = [];
  for (let i = 0; i <= 10; i += 1) {
    const r = i / 10;
    pts.push({
      x: x1 + (x2 - x1) * r,
      y: y1 + (y2 - y1) * r,
      pressure: 0.5,
      t: createdAt + i * 20,
    });
  }
  return {
    id,
    pageId: 'test-page',
    points: pts,
    style: { tool: 'pen', color: '#18181b', size: 3, opacity: 1 },
    bbox: computeStrokeBoundingBox(pts, 3),
    createdAt,
  };
}

const SAMPLE_PATHS: readonly TracePathStep[] = [
  {
    id: 'step-tier1',
    d: 'M 400 380 L 400 410',
    stepLabel: 'Tier 1 锚点',
    tier: 1,
    hint: '观察垂足位置',
  },
  {
    id: 'step-tier2',
    d: 'M 400 180 L 400 360',
    stepLabel: 'Tier 2 方向线',
    tier: 2,
    hint: '从 A 向下引辅助线',
  },
  {
    id: 'step-tier3',
    d: 'M 400 180 L 400 400 L 420 400',
    stepLabel: 'Tier 3 完整解',
    tier: 3,
    hint: 'AH ⊥ BC 完成等腰构造',
  },
];

const SAMPLE_LABELS: readonly TraceLabelItem[] = [
  {
    id: 'lbl-1',
    text: '锚点 H?',
    x: 410,
    y: 410,
    color: '#0d9488',
    fontSize: 16,
    stepIndex: 0,
    tier: 1,
  },
  {
    id: 'lbl-2',
    text: '垂线趋势',
    x: 420,
    y: 260,
    color: '#0284c7',
    fontSize: 16,
    stepIndex: 1,
    tier: 2,
  },
  {
    id: 'lbl-3',
    text: 'AH=6',
    x: 430,
    y: 300,
    color: '#4f46e5',
    fontSize: 16,
    stepIndex: 2,
    tier: 3,
  },
];

describe('Adaptive Socratic Controller & Micro-Drill', () => {
  it('filters paths and labels by tier in socratic mode while keeping standard mode intact', () => {
    const standardSlice = selectTraceForTier(SAMPLE_PATHS, SAMPLE_LABELS, 1, 'standard');
    expect(standardSlice.visiblePaths).toHaveLength(3);
    expect(standardSlice.visibleLabels).toHaveLength(3);
    expect(standardSlice.hiddenPathCount).toBe(0);

    const tier1Slice = selectTraceForTier(SAMPLE_PATHS, SAMPLE_LABELS, 1, 'socratic');
    expect(tier1Slice.visiblePaths.map((p) => p.id)).toEqual(['step-tier1']);
    expect(tier1Slice.visibleLabels.map((l) => l.id)).toEqual(['lbl-1']);
    expect(tier1Slice.hiddenPathCount).toBe(2);
    expect(tier1Slice.hasMoreTiers).toBe(true);
    expect(tier1Slice.currentTierHint).toBe('观察垂足位置');

    const tier2Slice = selectTraceForTier(SAMPLE_PATHS, SAMPLE_LABELS, 2, 'socratic');
    expect(tier2Slice.visiblePaths.map((p) => p.id)).toEqual(['step-tier1', 'step-tier2']);
    expect(tier2Slice.visibleLabels.map((l) => l.id)).toEqual(['lbl-1', 'lbl-2']);
    expect(tier2Slice.hiddenPathCount).toBe(1);
    expect(tier2Slice.currentTierHint).toBe('从 A 向下引辅助线');
  });

  it('exercises smooth restraint when user stroke aligns with unlocked/next tier trajectory', () => {
    const state = createInitialAdaptiveState('socratic');
    expect(state.unlockedTier).toBe(1);

    // User draws along vertical helper line AH (matches Tier 2 trajectory right below Tier 1)
    const alignedStroke = makeLineStroke('u-good', 402, 185, 402, 355, 2000);
    const outcome = evaluateAdaptiveStrokeStep(
      state,
      alignedStroke,
      SAMPLE_PATHS,
      { now: 3000 },
    );

    expect(outcome.aligned).toBe(true);
    expect(outcome.didEscalate).toBe(false);
    expect(outcome.nextState.unlockedTier).toBe(1); // Does NOT spoil Tier 2/3!
    expect(outcome.nextState.consecutiveDeviations).toBe(0);
    expect(outcome.nextState.activeFeedback?.tone).toBe('restraint');
    expect(outcome.nextState.activeFeedback?.title).toContain('思路契合');
  });

  it('auto-escalates tier only after reaching consecutive deviation threshold', () => {
    let state = createInitialAdaptiveState('socratic');

    // First deviated horizontal stroke far from vertical target line
    const off1 = makeLineStroke('u-bad-1', 120, 560, 260, 560, 2000);
    const out1 = evaluateAdaptiveStrokeStep(state, off1, SAMPLE_PATHS, { now: 2100 });
    expect(out1.aligned).toBe(false);
    expect(out1.didEscalate).toBe(false);
    expect(out1.nextState.unlockedTier).toBe(1);
    expect(out1.nextState.consecutiveDeviations).toBe(1);

    // Second consecutive deviated stroke triggers Tier 1 -> Tier 2 auto-unlock
    const off2 = makeLineStroke('u-bad-2', 120, 590, 260, 590, 3000);
    const out2 = evaluateAdaptiveStrokeStep(out1.nextState, off2, SAMPLE_PATHS, {
      now: 3100,
    });
    expect(out2.didEscalate).toBe(true);
    expect(out2.nextState.unlockedTier).toBe(2);
    expect(out2.nextState.consecutiveDeviations).toBe(0);
    expect(out2.nextState.escalationHistory).toHaveLength(1);
    expect(out2.nextState.escalationHistory[0]?.reason).toBe('repeated-deviation');
  });

  it('rejects perpendicular wrong-direction strokes even when passing close to target midpoint', () => {
    const state = createInitialAdaptiveState('socratic');
    // Passes straight across x=400 horizontally: perpendicular to vertical Tier 2 (cos ~ 0)
    const crossStroke = makeLineStroke('u-perp', 340, 270, 460, 270, 2000);
    const refPts = sampleSvgReferencePaths(SAMPLE_PATHS, 6, createHeadlessSvgGeometry);
    const dirCosine = computeStrokeDirectionAlignment(crossStroke.points, refPts);
    expect(dirCosine).not.toBeNull();
    expect(dirCosine!).toBeLessThan(0.2);

    const out = evaluateAdaptiveStrokeStep(state, crossStroke, SAMPLE_PATHS, {
      now: 2500,
    });
    expect(out.aligned).toBe(false);
  });

  it('supports anchor-only Socratic restraint and progressive tier unlock when tracePaths is empty', () => {
    const anchors: readonly TraceAnchorItem[] = [
      {
        id: 'a1',
        number: 1,
        x: 400,
        y: 380,
        radius: 38,
        title: '锚点 1',
        detail: '先观察底边投影点',
        stepIndex: 0,
        tier: 1,
      },
      {
        id: 'a2',
        number: 2,
        x: 400,
        y: 250,
        radius: 38,
        title: '锚点 2',
        detail: '顺竖直方向思考高线',
        stepIndex: 1,
        tier: 2,
      },
      {
        id: 'a3',
        number: 3,
        x: 520,
        y: 320,
        radius: 38,
        title: '锚点 3',
        detail: '计算最终数值',
        stepIndex: 2,
        tier: 3,
      },
    ];

    const state = createInitialAdaptiveState('socratic');
    // Drawing inside Tier 1 anchor spotlight keeps Tier 1 restrained (no spoiler)
    const alignedStroke = makeLineStroke('u-anchor-ok', 390, 375, 412, 385, 2000);
    const alignedOut = evaluateAdaptiveStrokeStep(state, alignedStroke, [], {
      traceAnchors: anchors,
      now: 2100,
    });
    expect(alignedOut.aligned).toBe(true);
    expect(alignedOut.didEscalate).toBe(false);
    expect(alignedOut.nextState.unlockedTier).toBe(1);
    expect(alignedOut.nextState.activeFeedback?.tone).toBe('restraint');

    // Consecutive off-anchor strokes auto-unlock Tier 2 even with zero tracePaths
    const miss1 = makeLineStroke('u-anchor-miss1', 920, 620, 980, 640, 2200);
    const res1 = evaluateAdaptiveStrokeStep(alignedOut.nextState, miss1, [], {
      traceAnchors: anchors,
      now: 2300,
    });
    expect(res1.didEscalate).toBe(false);
    expect(res1.nextState.consecutiveDeviations).toBe(1);

    const miss2 = makeLineStroke('u-anchor-miss2', 920, 650, 980, 660, 2400);
    const res2 = evaluateAdaptiveStrokeStep(res1.nextState, miss2, [], {
      traceAnchors: anchors,
      now: 2500,
    });
    expect(res2.didEscalate).toBe(true);
    expect(res2.nextState.unlockedTier).toBe(2);
    expect(res2.nextState.escalationHistory[0]?.reason).toBe('repeated-deviation');

    // Tier 1 display slice exposes only Tier 1 anchor and marks hasMoreTiers=true
    const tier1AnchorSlice = selectTraceForTier([], [], 1, 'socratic', anchors);
    expect(tier1AnchorSlice.visibleAnchors.map((a) => a.id)).toEqual(['a1']);
    expect(tier1AnchorSlice.hasMoreTiers).toBe(true);
    expect(tier1AnchorSlice.nextAvailableTier).toBe(2);
  });

  it('scales Micro-Drill 0.5x sweep duration dynamically relative to tracePlaybackSpeed', () => {
    const durAt1x = computeMicroDrillSweepDurationMs(250, 1);
    const durAt2x = computeMicroDrillSweepDurationMs(250, 2);
    const durAtHalf = computeMicroDrillSweepDurationMs(250, 0.5);

    expect(durAt1x).toBe(1400);
    expect(durAt2x).toBe(700);
    expect(durAtHalf).toBe(2800);
  });

  it('supports manual tier escalation, clamp at Tier 3, and guidance mode switching', () => {
    let state = createInitialAdaptiveState('socratic');
    state = escalateAdaptiveTier(state, 100);
    expect(state.unlockedTier).toBe(2);
    state = escalateAdaptiveTier(state, 200);
    expect(state.unlockedTier).toBe(3);
    state = escalateAdaptiveTier(state, 300);
    expect(state.unlockedTier).toBe(3);
    expect(state.activeFeedback?.tone).toBe('complete');

    state = setAdaptiveGuidanceMode(state, 'standard', 400);
    expect(state.guidanceMode).toBe('standard');
    expect(state.unlockedTier).toBe(3);

    state = setAdaptiveGuidanceMode(state, 'socratic', 500);
    expect(state.guidanceMode).toBe('socratic');
    expect(state.unlockedTier).toBe(1);
  });

  it('extracts localized corrective reference slice for deviated segments & toggles micro-drill', () => {
    const longPaths: readonly TracePathStep[] = [
      {
        id: 'long-ref',
        d: 'M 100 200 L 500 200',
        stepLabel: '长水平基准线',
        tier: 1,
      },
    ];
    const refPoints = sampleSvgReferencePaths(longPaths, 10, createHeadlessSvgGeometry);
    // User follows first half then bends downward around x=300..420
    const userBend: Stroke = {
      id: 'bend',
      pageId: 'p1',
      points: [
        { x: 100, y: 200, pressure: 0.5, t: 0 },
        { x: 240, y: 200, pressure: 0.5, t: 50 },
        { x: 340, y: 260, pressure: 0.5, t: 100 },
        { x: 420, y: 270, pressure: 0.5, t: 150 },
      ],
      style: { tool: 'pen', color: '#18181b', size: 3, opacity: 1 },
      bbox: { minX: 100, minY: 200, maxX: 420, maxY: 270 },
      createdAt: 1000,
    };

    const evalRes = evaluateTracing([userBend], longPaths, {
      createGeometryElement: createHeadlessSvgGeometry,
      deviationThresholdPx: 18,
    });
    expect(evalRes.deviatedSegments.length).toBeGreaterThan(0);

    const seg = evalRes.deviatedSegments[0]!;
    const sliceD = extractReferenceSliceForDeviation(seg, refPoints);
    expect(sliceD.startsWith('M ')).toBe(true);
    // Localized slice should start after x=200 (not all the way back at x=100)
    const firstXMatch = /^M\s*(-?\d+(?:\.\d+)?)/.exec(sliceD);
    expect(Number(firstXMatch?.[1] ?? 0)).toBeGreaterThan(200);

    const drilled = toggleAdaptiveMicroDrill(
      createInitialAdaptiveState('socratic'),
      evalRes.deviatedSegments,
      refPoints,
    );
    expect(drilled.microDrillActive).toBe(true);
    expect(drilled.microDrillPathD).toBe(sliceD);

    const toggledOff = toggleAdaptiveMicroDrill(
      drilled,
      evalRes.deviatedSegments,
      refPoints,
    );
    expect(toggledOff.microDrillActive).toBe(false);
    expect(toggledOff.microDrillPathD).toBeNull();
  });

  it('builds a valid keyless interactive Socratic demo preset with 3-tier anchors and paths', () => {
    const scenario = buildSocraticDemoPreset('demo-page-1', 1280, 720, 100_000);
    expect(scenario.baselineStrokes.length).toBeGreaterThanOrEqual(4);
    expect(scenario.scanResult.traceAnchors?.some((a) => a.tier === 1)).toBe(true);
    expect(scenario.scanResult.traceAnchors?.some((a) => a.tier === 2)).toBe(true);
    expect(scenario.scanResult.traceAnchors?.some((a) => a.tier === 3)).toBe(true);
    expect(scenario.scanResult.tracePaths.some((p) => p.tier === 1)).toBe(true);
    expect(scenario.scanResult.tracePaths.some((p) => p.tier === 2)).toBe(true);
    expect(scenario.scanResult.tracePaths.some((p) => p.tier === 3)).toBe(true);
    expect(scenario.scanResult.traceLabels.some((l) => l.tier === 1)).toBe(true);
    expect(scenario.scanResult.traceLabels.some((l) => l.tier === 3)).toBe(true);
  });
});
