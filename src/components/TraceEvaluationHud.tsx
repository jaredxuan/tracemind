import { useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Highlighter,
  Lightbulb,
  PauseCircle,
  PlayCircle,
  Repeat,
  RotateCcw,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import {
  evaluateAnchorZonePractice,
  evaluateSampledPointSets,
  resampleUserStrokes,
  sampleSvgReferencePaths,
  selectTraceForTier,
} from '../core/evaluation/index.ts';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

function resolveScoreBadge(score: number): {
  readonly label: string;
  readonly textClass: string;
  readonly barClass: string;
} {
  if (score >= 85) {
    return {
      label: '契合极佳',
      textClass: 'text-emerald-600 dark:text-emerald-400',
      barClass: 'bg-emerald-500',
    };
  }
  if (score >= 60) {
    return {
      label: '继续贴合',
      textClass: 'text-amber-600 dark:text-amber-400',
      barClass: 'bg-amber-500',
    };
  }
  return {
    label: '偏差较大',
    textClass: 'text-rose-600 dark:text-rose-400',
    barClass: 'bg-rose-500',
  };
}

export function TraceEvaluationHud() {
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const strokes = useCanvasStore((s) => s.strokes);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const { pageWidth, pageHeight } = resolveActivePageSize(pages, activePageId, viewportSize);

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const practiceModeEnabled = useAiTraceStore((s) => s.practiceModeEnabled);
  const highlightDeviations = useAiTraceStore((s) => s.highlightDeviations);
  const deviationThresholdPx = useAiTraceStore((s) => s.deviationThresholdPx);
  const evaluationResult = useAiTraceStore((s) => s.evaluationResult);
  const adaptiveState = useAiTraceStore((s) => s.adaptiveState);

  const togglePracticeMode = useAiTraceStore((s) => s.togglePracticeMode);
  const toggleHighlightDeviations = useAiTraceStore((s) => s.toggleHighlightDeviations);
  const setHighlightDeviations = useAiTraceStore((s) => s.setHighlightDeviations);
  const setEvaluationResult = useAiTraceStore((s) => s.setEvaluationResult);
  const resetPracticeBaseline = useAiTraceStore((s) => s.resetPracticeBaseline);
  const evaluateAdaptivePracticeStroke = useAiTraceStore(
    (s) => s.evaluateAdaptivePracticeStroke,
  );
  const toggleMicroDrill = useAiTraceStore((s) => s.toggleMicroDrill);
  const dismissAdaptiveFeedback = useAiTraceStore((s) => s.dismissAdaptiveFeedback);

  const session = sessionsByPage[activePageId];
  const prevPracticeIdsRef = useRef<Set<string>>(new Set());
  const sessionKeyRef = useRef<string>('');

  // Target display slice: full set in Standard mode; strictly unlocked tiers in Socratic mode
  const targetDisplaySlice = useMemo(() => {
    if (!session) return null;
    if (adaptiveState.guidanceMode !== 'socratic') {
      return selectTraceForTier(
        session.result.tracePaths,
        session.result.traceLabels,
        3,
        'standard',
        session.result.traceAnchors ?? [],
      );
    }
    return selectTraceForTier(
      session.result.tracePaths,
      session.result.traceLabels,
      adaptiveState.unlockedTier,
      'socratic',
      session.result.traceAnchors ?? [],
    );
  }, [session, adaptiveState.guidanceMode, adaptiveState.unlockedTier]);

  const targetReferencePaths = useMemo(
    () => targetDisplaySlice?.visiblePaths ?? [],
    [targetDisplaySlice],
  );
  const visibleAnchors = useMemo(
    () => targetDisplaySlice?.visibleAnchors ?? [],
    [targetDisplaySlice],
  );

  // Discretize reference SVG geometry once per active tier slice
  const referencePoints = useMemo(() => {
    if (!session) return [];
    return sampleSvgReferencePaths(targetReferencePaths, 6);
  }, [session, targetReferencePaths]);

  const practiceStrokes = useMemo(() => {
    if (!session) return [];
    const baselineSet = new Set(session.baselineStrokeIds);
    return strokes.filter((stroke) => !baselineSet.has(stroke.id));
  }, [session, strokes]);

  // Anchor-zone fit & progress evaluation when guidance has no SVG vectors (pure-anchor mode)
  const anchorZoneEval = useMemo(() => {
    if (!session || !practiceModeEnabled || referencePoints.length > 0 || visibleAnchors.length === 0) {
      return null;
    }
    const scaleX = pageWidth > 0 ? session.snapshotWidth / pageWidth : 1;
    const scaleY = pageHeight > 0 ? session.snapshotHeight / pageHeight : 1;
    const adjustedAnchors = visibleAnchors.map((anc) => {
      const off = session.anchorOffsets?.[anc.id];
      return off ? { ...anc, x: anc.x + off.dx, y: anc.y + off.dy } : anc;
    });
    return evaluateAnchorZonePractice(practiceStrokes, adjustedAnchors, {
      deviationThresholdPx,
      scaleX,
      scaleY,
    });
  }, [
    deviationThresholdPx,
    pageHeight,
    pageWidth,
    practiceModeEnabled,
    practiceStrokes,
    referencePoints.length,
    session,
    visibleAnchors,
  ]);

  // Trigger real-time closed-loop adaptive controller on each new stroke completed (onStrokeEnd)
  useEffect(() => {
    if (!session || !practiceModeEnabled) {
      return;
    }
    const nextSessionKey = `${activePageId}:${session.createdAt}`;
    if (sessionKeyRef.current !== nextSessionKey) {
      sessionKeyRef.current = nextSessionKey;
      prevPracticeIdsRef.current = new Set(practiceStrokes.map((s) => s.id));
      return;
    }

    const prevIds = prevPracticeIdsRef.current;
    const newlyAdded = practiceStrokes.filter((s) => !prevIds.has(s.id));
    prevPracticeIdsRef.current = new Set(practiceStrokes.map((s) => s.id));

    if (newlyAdded.length > 0 && adaptiveState.guidanceMode === 'socratic') {
      const latest = newlyAdded[newlyAdded.length - 1]!;
      evaluateAdaptivePracticeStroke(latest, pageWidth, pageHeight);
    }
  }, [
    activePageId,
    adaptiveState.guidanceMode,
    evaluateAdaptivePracticeStroke,
    pageHeight,
    pageWidth,
    practiceModeEnabled,
    practiceStrokes,
    session,
  ]);

  // Evaluate Chamfer distance & deviations whenever newly drawn practice strokes change
  useEffect(() => {
    if (!session || !practiceModeEnabled || referencePoints.length === 0) {
      setEvaluationResult(null);
      return;
    }

    const scaleX = pageWidth > 0 ? session.snapshotWidth / pageWidth : 1;
    const scaleY = pageHeight > 0 ? session.snapshotHeight / pageHeight : 1;
    const userGroups = resampleUserStrokes(practiceStrokes, 6, scaleX, scaleY);
    const result = evaluateSampledPointSets(userGroups, referencePoints, {
      deviationThresholdPx,
      coverageRadiusPx: deviationThresholdPx,
    });

    setEvaluationResult(result);
    if (
      result.deviatedSegments.length === 0 &&
      useAiTraceStore.getState().highlightDeviations
    ) {
      setHighlightDeviations(false);
    }
  }, [
    deviationThresholdPx,
    pageHeight,
    pageWidth,
    practiceModeEnabled,
    practiceStrokes,
    referencePoints,
    session,
    setEvaluationResult,
    setHighlightDeviations,
  ]);

  const feedback = adaptiveState.activeFeedback;

  useEffect(() => {
    if (!feedback || feedback.tone !== 'restraint') return;
    const timer = window.setTimeout(() => {
      dismissAdaptiveFeedback();
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [dismissAdaptiveFeedback, feedback]);

  if (!session) {
    return null;
  }

  const hasUserStrokes = Boolean(evaluationResult?.hasUserStrokes);
  const score = evaluationResult?.score ?? 0;
  const badge = resolveScoreBadge(score);
  const deviatedSegments = evaluationResult?.deviatedSegments ?? [];
  const maxDeviation = deviatedSegments.reduce(
    (max, seg) => Math.max(max, seg.maxDeviationPx),
    0,
  );

  // When practice scoring is paused and no transient feedback is showing, collapse to a quiet corner pill
  if (!practiceModeEnabled && !feedback) {
    return (
      <div
        data-testid="trace-evaluation-hud"
        aria-label="临摹契合度评估"
        className="fixed bottom-[172px] left-3 sm:bottom-auto sm:top-14 sm:left-3.5 z-30"
      >
        <button
          type="button"
          data-testid="practice-mode-toggle"
          aria-pressed={false}
          title="开启临摹练习评分"
          onClick={togglePracticeMode}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full tm-glass text-[11px] font-medium text-[var(--tm-ink-muted)] hover:text-[var(--tm-ink)] transition-colors"
        >
          <Target className="w-3.5 h-3.5 shrink-0" />
          <span>临摹练习</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      data-testid="trace-evaluation-hud"
      aria-label="临摹契合度评估"
      className="fixed bottom-[172px] left-3 sm:bottom-auto sm:top-14 sm:left-3.5 z-30 w-56 sm:w-60 max-w-[calc(100vw-2rem)] max-h-[30vh] sm:max-h-none overflow-y-auto rounded-2xl tm-glass p-3 transition-colors duration-200"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Target className="w-3.5 h-3.5 text-[var(--tm-studio)] shrink-0" />
          <span className="text-xs font-medium truncate">临摹评分</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="practice-mode-toggle"
            aria-pressed={practiceModeEnabled}
            title={practiceModeEnabled ? '点击暂停临摹评分' : '点击开启临摹评分'}
            onClick={togglePracticeMode}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium transition-colors ${
              practiceModeEnabled
                ? 'tm-studio-badge'
                : 'text-[var(--tm-ink-muted)] hover:bg-[var(--tm-surface-subtle)]'
            }`}
          >
            {practiceModeEnabled ? (
              <>
                <PlayCircle className="w-3 h-3" />
                <span>练习中</span>
              </>
            ) : (
              <>
                <PauseCircle className="w-3 h-3" />
                <span>已暂停</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="practice-reset-button"
            title="将当前画布设为新起点，重新计分"
            aria-label="重新开始练习计分"
            onClick={() =>
              resetPracticeBaseline(
                activePageId,
                strokes.map((s) => s.id),
              )
            }
            className="w-6 h-6 rounded-lg flex items-center justify-center tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!practiceModeEnabled ? (
        <p className="mt-2 text-[11px] tm-muted">评分已暂停</p>
      ) : referencePoints.length === 0 ? (
        anchorZoneEval && anchorZoneEval.totalAnchors > 0 ? (
          anchorZoneEval.hasUserStrokes ? (
            <div data-testid="anchor-zone-hud-metrics" className="mt-2.5 space-y-2.5">
              {(() => {
                const anchorBadge = resolveScoreBadge(anchorZoneEval.score);
                return (
                  <>
                    <div className="flex items-baseline justify-between">
                      <div className="flex items-baseline gap-1">
                        <span
                          data-testid="trace-fit-score"
                          className={`text-2xl font-semibold tabular-nums leading-none ${anchorBadge.textClass}`}
                        >
                          {anchorZoneEval.score}
                        </span>
                        <span className="text-[11px] tm-subtle">/ 100</span>
                      </div>
                      <span className={`text-[11px] font-medium ${anchorBadge.textClass}`}>
                        {anchorBadge.label}
                      </span>
                    </div>

                    <div className="w-full h-1 rounded-full bg-[var(--tm-surface-subtle)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${anchorBadge.barClass}`}
                        style={{ width: `${anchorZoneEval.score}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t tm-divider text-center">
                      <div>
                        <div className="text-[10px] tm-subtle">偏距</div>
                        <div className="text-[11px] font-medium tabular-nums">
                          {Math.round(anchorZoneEval.meanDistancePx)}px
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] tm-subtle">锚点</div>
                        <div
                          data-testid="anchor-zone-coverage-count"
                          className="text-[11px] font-medium tabular-nums"
                        >
                          {anchorZoneEval.coveredAnchors}/{anchorZoneEval.totalAnchors}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] tm-subtle">覆盖</div>
                        <div className="text-[11px] font-medium tabular-nums">
                          {Math.round(anchorZoneEval.coverageRatio * 100)}%
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          ) : (
            <div
              data-testid="practice-no-paths-state"
              className="mt-2.5 space-y-1 text-[11px] tm-muted"
            >
              <div>
                围绕当前 {anchorZoneEval.totalAnchors} 个①②③锚区落笔即可实时计分
              </div>
              {adaptiveState.guidanceMode === 'socratic' && (
                <div className="text-[10px] tm-subtle">
                  连续偏离锚区将自动解锁下一阶提示
                </div>
              )}
            </div>
          )
        ) : (
          <div
            data-testid="practice-no-paths-state"
            className="mt-2.5 text-[11px] tm-muted"
          >
            仅文本步骤，暂无锚区/矢量参考
          </div>
        )
      ) : !hasUserStrokes ? (
        <div
          data-testid="practice-waiting-state"
          className="mt-2.5 text-[11px] tm-muted"
        >
          沿引导线落笔即可实时评分
        </div>
      ) : (
        <div className="mt-2.5 space-y-2.5">
          {/* Score Hero */}
          <div className="flex items-baseline justify-between">
            <div className="flex items-baseline gap-1">
              <span
                data-testid="trace-fit-score"
                className={`text-2xl font-semibold tabular-nums leading-none ${badge.textClass}`}
              >
                {score}
              </span>
              <span className="text-[11px] tm-subtle">/ 100</span>
            </div>

            <span className={`text-[11px] font-medium ${badge.textClass}`}>
              {badge.label}
            </span>
          </div>

          {/* Hairline Progress */}
          <div className="w-full h-1 rounded-full bg-[var(--tm-surface-subtle)] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${badge.barClass}`}
              style={{ width: `${score}%` }}
            />
          </div>

          {/* Typographic Metrics */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t tm-divider text-center">
            <div>
              <div className="text-[10px] tm-subtle">偏差</div>
              <div
                data-testid="trace-chamfer-dist"
                className="text-[11px] font-medium tabular-nums"
              >
                {evaluationResult?.chamferDistancePx.toFixed(1)}px
              </div>
            </div>
            <div>
              <div className="text-[10px] tm-subtle">精准</div>
              <div className="text-[11px] font-medium tabular-nums">
                {evaluationResult?.precisionScore ?? 0}分
              </div>
            </div>
            <div>
              <div className="text-[10px] tm-subtle">覆盖</div>
              <div className="text-[11px] font-medium tabular-nums">
                {Math.round((evaluationResult?.coverageRatio ?? 0) * 100)}%
              </div>
            </div>
          </div>

          {/* Deviation Alert & Low-Saturation Controls */}
          {deviatedSegments.length > 0 ? (
            <div
              data-testid="deviation-alert-box"
              className="pt-2 border-t tm-divider space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {deviatedSegments.length} 段偏离 &gt;{deviationThresholdPx}px（峰值{' '}
                  {Math.round(maxDeviation)}px）
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="highlight-deviations-button"
                  aria-pressed={highlightDeviations}
                  onClick={toggleHighlightDeviations}
                  className={`flex items-center justify-center gap-1 h-7 px-2 rounded-lg text-[11px] font-medium transition-colors ${
                    highlightDeviations
                      ? 'tm-pill-active'
                      : 'bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)]'
                  }`}
                >
                  <Highlighter className="w-3 h-3 shrink-0" />
                  <span>{highlightDeviations ? '隐藏偏离' : '标出偏离'}</span>
                </button>

                <button
                  type="button"
                  data-testid="hud-micro-drill-button"
                  aria-pressed={adaptiveState.microDrillActive}
                  onClick={() => toggleMicroDrill()}
                  className={`flex items-center justify-center gap-1 h-7 px-2 rounded-lg text-[11px] font-medium transition-colors ${
                    adaptiveState.microDrillActive
                      ? 'tm-studio-badge'
                      : 'bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)]'
                  }`}
                >
                  <Repeat className="w-3 h-3 shrink-0" />
                  <span>{adaptiveState.microDrillActive ? '退出慢放' : '0.5x 慢放'}</span>
                </button>
              </div>
            </div>
          ) : (evaluationResult?.coverageRatio ?? 0) < 0.75 || score < 60 ? (
            <div
              data-testid="partial-coverage-badge"
              className="flex items-center gap-1.5 pt-1.5 text-[11px] tm-muted"
            >
              <Target className="w-3 h-3 text-[var(--tm-studio)] shrink-0" />
              <span>当前贴合，请继续其余笔画</span>
            </div>
          ) : (
            <div
              data-testid="no-deviation-badge"
              className="flex items-center gap-1.5 pt-1.5 text-[11px] text-[var(--tm-studio)]"
            >
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>笔迹贴合良好</span>
            </div>
          )}
        </div>
      )}

      {/* Momentary Studio Toast */}
      {feedback && (
        <div
          data-testid="adaptive-feedback-toast"
          className="mt-2.5 pt-2.5 border-t tm-divider text-[11px]"
        >
          <div className="flex items-start gap-1.5">
            {feedback.tone === 'restraint' ? (
              <Sparkles className="w-3.5 h-3.5 text-[var(--tm-studio)] shrink-0 mt-0.5" />
            ) : feedback.tone === 'escalate' ? (
              <Lightbulb className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <Target className="w-3.5 h-3.5 text-[var(--tm-studio)] shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <div className="font-medium leading-snug">{feedback.title}</div>
              <p className="mt-0.5 text-[10px] leading-relaxed tm-muted">
                {feedback.message}
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭自适应反馈"
              onClick={dismissAdaptiveFeedback}
              className="p-0.5 rounded opacity-55 hover:opacity-100 transition-opacity"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
