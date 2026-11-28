import { useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Highlighter,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Target,
} from 'lucide-react';
import {
  evaluateSampledPointSets,
  resampleUserStrokes,
  sampleSvgReferencePaths,
} from '../core/evaluation/index.ts';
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
  const activePageId = useCanvasStore((s) => s.activePageId);
  const strokes = useCanvasStore((s) => s.strokes);

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const practiceModeEnabled = useAiTraceStore((s) => s.practiceModeEnabled);
  const highlightDeviations = useAiTraceStore((s) => s.highlightDeviations);
  const deviationThresholdPx = useAiTraceStore((s) => s.deviationThresholdPx);
  const evaluationResult = useAiTraceStore((s) => s.evaluationResult);

  const togglePracticeMode = useAiTraceStore((s) => s.togglePracticeMode);
  const toggleHighlightDeviations = useAiTraceStore((s) => s.toggleHighlightDeviations);
  const setHighlightDeviations = useAiTraceStore((s) => s.setHighlightDeviations);
  const setEvaluationResult = useAiTraceStore((s) => s.setEvaluationResult);
  const resetPracticeBaseline = useAiTraceStore((s) => s.resetPracticeBaseline);

  const session = sessionsByPage[activePageId];

  // Discretize reference SVG geometry once per scan session using SVGGeometryElement.getPointAtLength()
  const referencePoints = useMemo(() => {
    if (!session) return [];
    return sampleSvgReferencePaths(session.result.tracePaths, 6);
  }, [session]);

  const practiceStrokes = useMemo(() => {
    if (!session) return [];
    const baselineSet = new Set(session.baselineStrokeIds);
    return strokes.filter((stroke) => !baselineSet.has(stroke.id));
  }, [session, strokes]);

  // Evaluate Chamfer distance & deviations whenever newly drawn practice strokes change
  useEffect(() => {
    if (!session || !practiceModeEnabled || referencePoints.length === 0) {
      setEvaluationResult(null);
      return;
    }

    const userGroups = resampleUserStrokes(practiceStrokes, 6, 1, 1);
    const result = evaluateSampledPointSets(userGroups, referencePoints, {
      deviationThresholdPx,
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
    practiceModeEnabled,
    practiceStrokes,
    referencePoints,
    session,
    setEvaluationResult,
    setHighlightDeviations,
  ]);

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

  return (
    <aside
      data-testid="trace-evaluation-hud"
      aria-label="临摹契合度评估"
      className="fixed top-16 left-4 z-30 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-200/90 bg-white/92 p-3.5 text-zinc-800 shadow-xl shadow-zinc-900/10 backdrop-blur-xl transition-colors duration-200 dark:border-zinc-700/80 dark:bg-zinc-900/92 dark:text-zinc-100 dark:shadow-black/50"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Target className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          <span className="text-xs font-semibold truncate">临摹练习模式</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="practice-mode-toggle"
            aria-pressed={practiceModeEnabled}
            title={practiceModeEnabled ? '点击暂停临摹评分' : '点击开启临摹评分'}
            onClick={togglePracticeMode}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-medium transition-colors ${
              practiceModeEnabled
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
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
            className="w-6 h-6 rounded-lg flex items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!practiceModeEnabled ? (
        <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
          临摹评分已暂停。开启“练习中”后，新画笔迹将实时计算与参考轨迹的契合度。
        </p>
      ) : referencePoints.length === 0 ? (
        <div
          data-testid="practice-no-paths-state"
          className="mt-3 rounded-xl bg-zinc-100/80 dark:bg-zinc-800/60 px-3 py-2.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300"
        >
          本次结果仅包含文字标签（无几何参考线），可直接点击右侧“确认写入笔记”。
        </div>
      ) : !hasUserStrokes ? (
        <div
          data-testid="practice-waiting-state"
          className="mt-3 rounded-xl bg-zinc-100/80 dark:bg-zinc-800/60 px-3 py-2.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300"
        >
          等待落笔练习… 请沿着参考线描摹，系统将实时评估契合度。
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          {/* Score Hero */}
          <div className="flex items-end justify-between">
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                临摹契合度
              </div>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span
                  data-testid="trace-fit-score"
                  className={`text-2xl font-bold tabular-nums leading-none ${badge.textClass}`}
                >
                  {score}
                </span>
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">/ 100</span>
              </div>
            </div>

            <span
              className={`px-2 py-0.5 rounded-lg text-[11px] font-medium bg-zinc-100 dark:bg-zinc-800 ${badge.textClass}`}
            >
              {badge.label}
            </span>
          </div>

          {/* Progress Bar */}
          <div className="w-full h-1.5 rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${badge.barClass}`}
              style={{ width: `${score}%` }}
            />
          </div>

          {/* Sub-Metrics */}
          <div className="grid grid-cols-3 gap-1.5 pt-0.5 text-center">
            <div className="rounded-xl bg-zinc-100/70 dark:bg-zinc-800/60 px-1.5 py-1.5">
              <div className="text-[10px] text-zinc-400 dark:text-zinc-500">双向偏差</div>
              <div
                data-testid="trace-chamfer-dist"
                className="text-[11px] font-semibold tabular-nums text-zinc-700 dark:text-zinc-200"
              >
                {evaluationResult?.chamferDistancePx.toFixed(1)}px
              </div>
            </div>
            <div className="rounded-xl bg-zinc-100/70 dark:bg-zinc-800/60 px-1.5 py-1.5">
              <div className="text-[10px] text-zinc-400 dark:text-zinc-500">落笔精准</div>
              <div className="text-[11px] font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">
                {evaluationResult?.precisionScore ?? 0}分
              </div>
            </div>
            <div className="rounded-xl bg-zinc-100/70 dark:bg-zinc-800/60 px-1.5 py-1.5">
              <div className="text-[10px] text-zinc-400 dark:text-zinc-500">覆盖率</div>
              <div className="text-[11px] font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">
                {Math.round((evaluationResult?.coverageRatio ?? 0) * 100)}%
              </div>
            </div>
          </div>

          {/* Deviation Alert & Highlight Button */}
          {deviatedSegments.length > 0 ? (
            <div
              data-testid="deviation-alert-box"
              className="rounded-xl border border-amber-200/80 bg-amber-50/80 p-2.5 dark:border-amber-900/50 dark:bg-amber-950/30"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>
                  {deviatedSegments.length} 段偏离 &gt;{deviationThresholdPx}px（峰值{' '}
                  {Math.round(maxDeviation)}px）
                </span>
              </div>
              <button
                type="button"
                data-testid="highlight-deviations-button"
                aria-pressed={highlightDeviations}
                onClick={toggleHighlightDeviations}
                className={`mt-2 w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                  highlightDeviations
                    ? 'bg-rose-600 text-white shadow-xs hover:bg-rose-500'
                    : 'bg-amber-500 text-white hover:bg-amber-600 shadow-xs'
                }`}
              >
                <Highlighter className="w-3 h-3" />
                <span>{highlightDeviations ? '正在闪烁提示 · 点击关闭' : '高亮偏离段'}</span>
              </button>
            </div>
          ) : (evaluationResult?.coverageRatio ?? 0) < 0.75 || score < 60 ? (
            <div
              data-testid="partial-coverage-badge"
              className="flex items-center gap-1.5 rounded-xl bg-sky-50/85 dark:bg-sky-950/35 px-2.5 py-2 text-[11px] font-medium text-sky-700 dark:text-sky-300"
            >
              <Target className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              <span>已画部分贴合参考线，请继续完成其余笔画</span>
            </div>
          ) : (
            <div
              data-testid="no-deviation-badge"
              className="flex items-center gap-1.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 px-2.5 py-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>笔迹贴合良好，无显著偏离</span>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
