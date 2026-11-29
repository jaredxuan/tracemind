import { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ANALYSIS_MODE_META,
  convertTraceToCanvasStrokes,
  resolveProviderDescriptor,
} from '../core/ai/index.ts';
import { selectTraceForTier } from '../core/evaluation/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

const TIER_STAGE_LABEL = {
  1: 'Tier 1/3 · 破题锚点',
  2: 'Tier 2/3 · 方向骨架',
  3: 'Tier 3/3 · 完整精解',
} as const;

export function TraceControlPanel() {
  const activePageId = useCanvasStore((s) => s.activePageId);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const commitBatchStrokes = useCanvasStore((s) => s.commitBatchStrokes);

  const scanError = useAiTraceStore((s) => s.scanError);
  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const traceVisible = useAiTraceStore((s) => s.traceVisible);
  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);
  const isPlaying = useAiTraceStore((s) => s.isPlaying);
  const currentStepIndex = useAiTraceStore((s) => s.currentStepIndex);
  const isDiagnosisExpanded = useAiTraceStore((s) => s.isDiagnosisExpanded);
  const guidanceMode = useAiTraceStore((s) => s.guidanceMode);
  const adaptiveState = useAiTraceStore((s) => s.adaptiveState);
  const practiceModeEnabled = useAiTraceStore((s) => s.practiceModeEnabled);
  const evaluationResult = useAiTraceStore((s) => s.evaluationResult);

  const dismissError = useAiTraceStore((s) => s.dismissError);
  const openSettings = useAiTraceStore((s) => s.openSettings);
  const clearPageTrace = useAiTraceStore((s) => s.clearPageTrace);
  const toggleTraceVisible = useAiTraceStore((s) => s.toggleTraceVisible);
  const setTraceOpacity = useAiTraceStore((s) => s.setTraceOpacity);
  const setDiagnosisExpanded = useAiTraceStore((s) => s.setDiagnosisExpanded);
  const setGuidanceMode = useAiTraceStore((s) => s.setGuidanceMode);
  const escalateTierManual = useAiTraceStore((s) => s.escalateTierManual);
  const toggleMicroDrill = useAiTraceStore((s) => s.toggleMicroDrill);
  const togglePlay = useAiTraceStore((s) => s.togglePlay);
  const replay = useAiTraceStore((s) => s.replay);
  const jumpToStep = useAiTraceStore((s) => s.jumpToStep);
  const prevStep = useAiTraceStore((s) => s.prevStep);
  const nextStep = useAiTraceStore((s) => s.nextStep);

  const session = sessionsByPage[activePageId];

  const displaySlice = useMemo(() => {
    if (!session) return null;
    return selectTraceForTier(
      session.result.tracePaths,
      session.result.traceLabels,
      adaptiveState.unlockedTier,
      adaptiveState.guidanceMode,
    );
  }, [session, adaptiveState.unlockedTier, adaptiveState.guidanceMode]);

  const stepEntries = useMemo(() => {
    if (!displaySlice) return [];
    const { visiblePaths: tracePaths, visibleLabels: traceLabels, visibleStepCount: total } =
      displaySlice;
    const items: Array<{ readonly index: number; readonly label: string }> = [];

    for (let i = 0; i < total; i += 1) {
      const pathStep = tracePaths[i];
      const labelsAtStep = traceLabels.filter((l) => l.stepIndex === i);
      if (pathStep) {
        const suffix =
          labelsAtStep.length > 0
            ? ` · [${labelsAtStep.map((l) => l.text).join(' / ')}]`
            : '';
        items.push({ index: i, label: `${pathStep.stepLabel}${suffix}` });
      } else if (labelsAtStep.length > 0) {
        items.push({
          index: i,
          label: `标注：${labelsAtStep.map((l) => l.text).join('、')}`,
        });
      } else {
        items.push({ index: i, label: `步骤 ${i + 1}` });
      }
    }
    return items;
  }, [displaySlice]);

  const totalSteps = stepEntries.length;
  const deviatedSegments = evaluationResult?.deviatedSegments ?? [];

  const handleCommitToCanvas = () => {
    if (!session) return;
    const defaultColor = ANALYSIS_MODE_META[session.result.mode].defaultStrokeColor;
    const batchStrokes = convertTraceToCanvasStrokes({
      pageId: activePageId,
      tracePaths: session.result.tracePaths,
      traceLabels: session.result.traceLabels,
      snapshotWidth: session.snapshotWidth,
      snapshotHeight: session.snapshotHeight,
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      preserveCoordinateScale: true,
      defaultColor,
    });

    if (batchStrokes.length > 0) {
      commitBatchStrokes(batchStrokes, '确认写入 AI 标注笔记');
    }
    clearPageTrace(activePageId);
  };

  return (
    <div className="fixed top-16 right-4 z-30 w-80 sm:w-[340px] max-w-[calc(100vw-2rem)] flex flex-col gap-2.5 pointer-events-none">
      {/* Error Toast / Actionable Alert */}
      {scanError && (
        <div
          data-testid="scan-error-banner"
          role="alert"
          className="pointer-events-auto rounded-2xl border border-rose-200/90 bg-white/95 p-3.5 text-xs text-zinc-800 shadow-lg shadow-rose-950/10 backdrop-blur-xl dark:border-rose-900/70 dark:bg-zinc-900/95 dark:text-zinc-100"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-rose-600 dark:text-rose-400">
                AI 扫描未完成
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                {scanError.message}
              </p>

              {scanError.needsKeySetup && (
                <button
                  type="button"
                  data-testid="error-open-settings"
                  onClick={() => {
                    dismissError();
                    openSettings();
                  }}
                  className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-medium hover:bg-indigo-500 transition-colors"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>打开 API 设置</span>
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="scan-error-dismiss"
              aria-label="关闭错误提示"
              onClick={dismissError}
              className="p-1 rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Trace Overlay HUD & Diagnosis Drawer */}
      {session && (
        <div
          data-testid="trace-control-panel"
          className="pointer-events-auto flex flex-col max-h-[calc(100vh-225px)] rounded-2xl border border-zinc-200/90 bg-white/92 text-zinc-800 shadow-xl shadow-zinc-900/10 backdrop-blur-xl dark:border-zinc-700/80 dark:bg-zinc-900/92 dark:text-zinc-100 dark:shadow-black/50 overflow-hidden"
        >
          {/* Panel Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span className="text-xs font-semibold truncate">
                {ANALYSIS_MODE_META[session.result.mode].shortLabel}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-100 text-zinc-500 font-mono dark:bg-zinc-800 dark:text-zinc-400 truncate max-w-36">
                {session.result.providerLabel ??
                  resolveProviderDescriptor(session.result.provider).shortName}{' '}
                · {session.result.model}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="trace-visibility-toggle"
                title={traceVisible ? '隐藏临摹层' : '显示临摹层'}
                aria-label={traceVisible ? '隐藏临摹层' : '显示临摹层'}
                onClick={toggleTraceVisible}
                className={`p-1.5 rounded-lg transition-colors ${
                  traceVisible
                    ? 'text-indigo-600 bg-indigo-50 dark:text-indigo-400 dark:bg-indigo-950/50'
                    : 'text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {traceVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                data-testid="trace-clear-button"
                title="关闭临摹结果"
                aria-label="关闭临摹结果"
                onClick={() => clearPageTrace(activePageId)}
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Collapsible Diagnosis Section */}
          <div className="border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
            <button
              type="button"
              data-testid="diagnosis-toggle"
              onClick={() => setDiagnosisExpanded(!isDiagnosisExpanded)}
              className="w-full flex items-center justify-between px-3.5 py-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <span>AI 诊断与解答</span>
              {isDiagnosisExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              )}
            </button>
            {isDiagnosisExpanded && (
              <div
                data-testid="diagnosis-content"
                className="px-3.5 pb-3 max-h-28 overflow-y-auto text-xs leading-relaxed text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap"
              >
                {session.result.diagnosis}
              </div>
            )}
          </div>

          {/* 3-Tier Socratic Scaffolding & Mode Switch */}
          <div className="px-3.5 py-2.5 border-b border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/35 shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                {adaptiveState.guidanceMode === 'socratic'
                  ? TIER_STAGE_LABEL[adaptiveState.unlockedTier]
                  : '标准模式 · 全部展开'}
              </span>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-zinc-200/75 dark:bg-zinc-800 shrink-0">
                <button
                  type="button"
                  data-testid="panel-mode-standard"
                  onClick={() => setGuidanceMode('standard')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${
                    guidanceMode === 'standard'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
                      : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  标准
                </button>
                <button
                  type="button"
                  data-testid="panel-mode-socratic"
                  onClick={() => setGuidanceMode('socratic')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${
                    guidanceMode === 'socratic'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  苏格拉底
                </button>
              </div>
            </div>

            {adaptiveState.guidanceMode === 'socratic' && displaySlice && (
              <div
                data-testid="socratic-scaffolding-card"
                className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-2.5 py-2 space-y-1.5 dark:border-indigo-900/50 dark:bg-indigo-950/30"
              >
                {displaySlice.currentTierHint && (
                  <p className="text-[11px] leading-relaxed text-indigo-900 dark:text-indigo-200">
                    “{displaySlice.currentTierHint}”
                  </p>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-indigo-600/90 dark:text-indigo-400">
                    {displaySlice.hiddenPathCount > 0
                      ? `尚有 ${displaySlice.hiddenPathCount} 条高阶线索暂未剧透`
                      : '全部 3 层线索已解锁'}
                  </span>

                  {displaySlice.hasMoreTiers && (
                    <button
                      type="button"
                      data-testid="socratic-next-tier-button"
                      onClick={escalateTierManual}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-medium hover:bg-indigo-500 transition-colors shrink-0"
                    >
                      <span>下一层提示</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Playback Controls & Opacity Slider */}
          <div className="px-3.5 py-2.5 space-y-2.5 border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="trace-play-pause"
                  title={isPlaying ? '暂停播放' : '逐笔播放'}
                  aria-label={isPlaying ? '暂停播放' : '逐笔播放'}
                  onClick={() => togglePlay(totalSteps)}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xl bg-zinc-900 text-white text-xs font-medium hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 transition-colors"
                >
                  {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{isPlaying ? '暂停' : '播放'}</span>
                </button>

                <button
                  type="button"
                  data-testid="trace-prev-step"
                  title="上一步"
                  aria-label="上一步"
                  disabled={currentStepIndex <= 0}
                  onClick={prevStep}
                  className="w-7 h-7 rounded-xl flex items-center justify-center text-zinc-600 hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  data-testid="trace-next-step"
                  title="下一步"
                  aria-label="下一步"
                  disabled={currentStepIndex >= totalSteps}
                  onClick={() => nextStep(totalSteps)}
                  className="w-7 h-7 rounded-xl flex items-center justify-center text-zinc-600 hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  data-testid="trace-replay"
                  title="从头重播"
                  aria-label="从头重播"
                  onClick={replay}
                  className="w-7 h-7 rounded-xl flex items-center justify-center text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <span
                data-testid="trace-step-counter"
                className="text-[11px] font-medium tabular-nums text-zinc-500 dark:text-zinc-400"
              >
                {Math.min(currentStepIndex + (isPlaying ? 1 : 0), totalSteps)} / {totalSteps}
              </span>
            </div>

            {/* Opacity Slider */}
            <div className="flex items-center gap-2.5">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0">
                透明度
              </span>
              <input
                type="range"
                data-testid="trace-opacity-slider"
                aria-label="临摹层透明度"
                min={0}
                max={100}
                value={traceOpacity}
                onChange={(e) => setTraceOpacity(Number(e.target.value))}
                className="tracemind-slider flex-1 bg-zinc-200 text-indigo-600 dark:bg-zinc-700 dark:text-indigo-400"
              />
              <span
                data-testid="trace-opacity-value"
                className="w-9 text-right text-[11px] tabular-nums font-medium text-zinc-700 dark:text-zinc-200"
              >
                {traceOpacity}%
              </span>
            </div>

            {practiceModeEnabled && deviatedSegments.length > 0 && (
              <button
                type="button"
                data-testid="micro-drill-control-button"
                aria-pressed={adaptiveState.microDrillActive}
                onClick={() => toggleMicroDrill()}
                className={`w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl text-[11px] font-medium transition-colors ${
                  adaptiveState.microDrillActive
                    ? 'bg-sky-600 text-white shadow-xs hover:bg-sky-500'
                    : 'bg-sky-50 text-sky-700 border border-sky-200/80 hover:bg-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60 dark:hover:bg-sky-900/50'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>
                  {adaptiveState.microDrillActive
                    ? '正在 0.5x 慢放偏离段 · 点击停止'
                    : '偏离段慢放微练 (0.5x)'}
                </span>
              </button>
            )}
          </div>

          {/* Interactive Step Bar (步骤条) */}
          <div
            data-testid="trace-step-list"
            className="p-2.5 overflow-y-auto space-y-1 flex-1 min-h-0"
          >
            {stepEntries.map((entry) => {
              const isCompleted = entry.index < currentStepIndex;
              const isCurrent = entry.index === currentStepIndex;

              return (
                <button
                  key={entry.index}
                  type="button"
                  data-testid={`trace-step-item-${entry.index}`}
                  onClick={() => jumpToStep(entry.index, true)}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-left text-xs transition-colors ${
                    isCurrent
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : isCompleted
                        ? 'bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70 dark:bg-zinc-800/70 dark:text-zinc-200 dark:hover:bg-zinc-800'
                        : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-semibold shrink-0 tabular-nums ${
                      isCurrent
                        ? 'bg-white/20 text-white'
                        : isCompleted
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-zinc-200/80 text-zinc-500 dark:bg-zinc-700 dark:text-zinc-400'
                    }`}
                  >
                    {entry.index + 1}
                  </span>
                  <span className="truncate">{entry.label}</span>
                </button>
              );
            })}
          </div>

          {/* Primary CTA: Commit AI Paths & Labels to Canvas Notes */}
          <div className="p-2.5 border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 shrink-0">
            <button
              type="button"
              data-testid="commit-to-canvas-button"
              onClick={handleCommitToCanvas}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors"
            >
              <CheckCheck className="w-4 h-4" />
              <span>确认写入笔记</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
