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
  Spline,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ANALYSIS_MODE_META,
  convertTraceToCanvasStrokes,
  resolveProviderDescriptor,
  resolveScanAnchors,
} from '../core/ai/index.ts';
import {
  translateStrokeObject,
} from '../core/canvas/index.ts';
import { selectTraceForTier } from '../core/evaluation/index.ts';
import { mapPointToGridCell } from '../core/vision/index.ts';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { RichMathText } from './RichMathText.tsx';
import { TraceFollowUpList } from './TraceFollowUpList.tsx';
import { TraceStepCardList } from './TraceStepCardList.tsx';

const TIER_STAGE_LABEL = {
  1: '阶段 1/3 · 破题锚点',
  2: '阶段 2/3 · 方向提示',
  3: '阶段 3/3 · 完整解析',
} as const;

export function TraceControlPanel() {
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const theme = useCanvasStore((s) => s.theme);
  const commitBatchStrokes = useCanvasStore((s) => s.commitBatchStrokes);
  const { pageWidth, pageHeight } = resolveActivePageSize(pages, activePageId, viewportSize);

  const scanError = useAiTraceStore((s) => s.scanError);
  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const traceVisible = useAiTraceStore((s) => s.traceVisible);
  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);
  const isPlaying = useAiTraceStore((s) => s.isPlaying);
  const currentStepIndex = useAiTraceStore((s) => s.currentStepIndex);
  const hoveredStepIndex = useAiTraceStore((s) => s.hoveredStepIndex);
  const pinnedStepIndex = useAiTraceStore((s) => s.pinnedStepIndex);
  const vectorOverlayVisible = useAiTraceStore((s) => s.vectorOverlayVisible);
  const magnifierEnabled = useAiTraceStore((s) => s.magnifierEnabled);
  const isDiagnosisExpanded = useAiTraceStore((s) => s.isDiagnosisExpanded);
  const guidanceMode = useAiTraceStore((s) => s.guidanceMode);
  const adaptiveState = useAiTraceStore((s) => s.adaptiveState);
  const practiceModeEnabled = useAiTraceStore((s) => s.practiceModeEnabled);
  const evaluationResult = useAiTraceStore((s) => s.evaluationResult);

  const dismissError = useAiTraceStore((s) => s.dismissError);
  const openSettings = useAiTraceStore((s) => s.openSettings);
  const clearPageTrace = useAiTraceStore((s) => s.clearPageTrace);
  const toggleTraceVisible = useAiTraceStore((s) => s.toggleTraceVisible);
  const toggleVectorOverlay = useAiTraceStore((s) => s.toggleVectorOverlay);
  const toggleMagnifierEnabled = useAiTraceStore((s) => s.toggleMagnifierEnabled);
  const resetSessionOffsets = useAiTraceStore((s) => s.resetSessionOffsets);
  const setTraceOpacity = useAiTraceStore((s) => s.setTraceOpacity);
  const setDiagnosisExpanded = useAiTraceStore((s) => s.setDiagnosisExpanded);
  const setGuidanceMode = useAiTraceStore((s) => s.setGuidanceMode);
  const escalateTierManual = useAiTraceStore((s) => s.escalateTierManual);
  const toggleMicroDrill = useAiTraceStore((s) => s.toggleMicroDrill);
  const togglePlay = useAiTraceStore((s) => s.togglePlay);
  const jumpToStep = useAiTraceStore((s) => s.jumpToStep);
  const setHoveredStepIndex = useAiTraceStore((s) => s.setHoveredStepIndex);
  const setPinnedStepIndex = useAiTraceStore((s) => s.setPinnedStepIndex);
  const prefillStepFollowUp = useAiTraceStore((s) => s.prefillStepFollowUp);

  const session = sessionsByPage[activePageId];
  const followUpHistory = session?.followUpHistory ?? [];

  const resolvedAnchors = useMemo(() => {
    if (!session) return [];
    const defaultCol = ANALYSIS_MODE_META[session.result.mode].defaultStrokeColor;
    return resolveScanAnchors(session.result, defaultCol);
  }, [session]);

  const displaySlice = useMemo(() => {
    if (!session) return null;
    return selectTraceForTier(
      session.result.tracePaths,
      session.result.traceLabels,
      adaptiveState.unlockedTier,
      adaptiveState.guidanceMode,
      resolvedAnchors,
    );
  }, [session, adaptiveState.unlockedTier, adaptiveState.guidanceMode, resolvedAnchors]);

  const stepCards = useMemo(() => {
    if (!displaySlice || !session) return [];
    const defaultCol = ANALYSIS_MODE_META[session.result.mode].defaultStrokeColor;
    const anchors = displaySlice.visibleAnchors;

    if (anchors.length > 0) {
      return anchors.map((anchor, idx) => {
        const offset = session.anchorOffsets?.[anchor.id];
        const ax = anchor.x + (offset?.dx ?? 0);
        const ay = anchor.y + (offset?.dy ?? 0);
        return {
          index: idx,
          stepIndex: anchor.stepIndex,
          number: anchor.number,
          title: anchor.title,
          detail: anchor.detail,
          gridCell: mapPointToGridCell(ax, ay, pageWidth, pageHeight),
          color: anchor.color ?? defaultCol,
        };
      });
    }

    const { visiblePaths, visibleLabels, visibleStepCount } = displaySlice;
    const items: Array<{
      readonly index: number;
      readonly stepIndex: number;
      readonly number: number;
      readonly title: string;
      readonly detail: string;
      readonly gridCell: string;
      readonly color: string;
    }> = [];

    for (let i = 0; i < visibleStepCount; i += 1) {
      const pathStep = visiblePaths[i];
      const lbls = visibleLabels.filter((l) => l.stepIndex === i);
      const firstLbl = lbls[0];
      items.push({
        index: i,
        stepIndex: i,
        number: i + 1,
        title: pathStep?.stepLabel ?? (firstLbl ? `标注 · ${firstLbl.text}` : `步骤 ${i + 1}`),
        detail:
          pathStep?.hint ??
          firstLbl?.hint ??
          (lbls.length > 0 ? lbls.map((l) => l.text).join('、') : '对应区域提示'),
        gridCell: firstLbl ? mapPointToGridCell(firstLbl.x, firstLbl.y, pageWidth, pageHeight) : '',
        color: pathStep?.color ?? firstLbl?.color ?? defaultCol,
      });
    }
    return items;
  }, [displaySlice, pageHeight, pageWidth, session]);

  const totalSteps = displaySlice?.visibleStepCount ?? 0;
  const deviatedSegments = evaluationResult?.deviatedSegments ?? [];
  const hasVectors = (displaySlice?.visiblePaths.length ?? 0) > 0;
  const hasCustomOffsets = Boolean(
    session &&
      ((session.vectorLayerOffset &&
        (session.vectorLayerOffset.dx !== 0 || session.vectorLayerOffset.dy !== 0)) ||
        Object.values(session.anchorOffsets ?? {}).some((o) => o.dx !== 0 || o.dy !== 0)),
  );

  const handleCommitToCanvas = () => {
    if (!session || !displaySlice) return;
    const defaultColor = ANALYSIS_MODE_META[session.result.mode].defaultStrokeColor;
    const vecOffset = session.vectorLayerOffset ?? { dx: 0, dy: 0 };

    const adjustedLabels = displaySlice.visibleLabels.map((l) => ({
      ...l,
      x: l.x + vecOffset.dx,
      y: l.y + vecOffset.dy,
    }));
    const adjustedAnchors = displaySlice.visibleAnchors.map((a) => {
      const aOff = session.anchorOffsets?.[a.id];
      return {
        ...a,
        x: a.x + (aOff?.dx ?? 0),
        y: a.y + (aOff?.dy ?? 0),
      };
    });

    const rawBatch = convertTraceToCanvasStrokes({
      pageId: activePageId,
      tracePaths: vectorOverlayVisible ? displaySlice.visiblePaths : [],
      traceLabels: adjustedLabels,
      traceAnchors: adjustedAnchors,
      snapshotWidth: session.snapshotWidth,
      snapshotHeight: session.snapshotHeight,
      viewportWidth: pageWidth,
      viewportHeight: pageHeight,
      preserveCoordinateScale: true,
      defaultColor,
    });

    const batchStrokes =
      vecOffset.dx !== 0 || vecOffset.dy !== 0
        ? rawBatch.map((s) =>
            !s.textAnnotation ? translateStrokeObject(s, vecOffset.dx, vecOffset.dy) : s,
          )
        : rawBatch;

    if (batchStrokes.length > 0) {
      commitBatchStrokes(batchStrokes, '确认写入 AI 标注笔记');
    }
    clearPageTrace(activePageId);
  };

  const activeFocusStep = hoveredStepIndex ?? pinnedStepIndex;

  return (
    <div className="fixed top-14 right-3 left-3 sm:left-auto sm:right-3.5 z-30 w-auto sm:w-[340px] md:w-[356px] max-w-[calc(100vw-1.5rem)] flex flex-col gap-2.5 pointer-events-none">
      {scanError && (
        <div
          data-testid="scan-error-banner"
          role="alert"
          className="pointer-events-auto rounded-xl tm-glass p-3.5 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-rose-700 dark:text-rose-300">
                AI 扫描未完成
              </div>
              <p className="mt-1 text-[11px] leading-relaxed tm-muted">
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
                  className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg tm-pill-active text-[11px] font-medium hover:opacity-90 transition-opacity"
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
              className="p-1 rounded-lg tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {session && (
        <div
          data-testid="trace-control-panel"
          className="pointer-events-auto flex flex-col max-h-[42vh] sm:max-h-[calc(100vh-168px)] rounded-2xl tm-glass overflow-hidden"
        >
          {/* Header with clean optical & vector toggles */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b tm-divider shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-medium truncate">
                {ANALYSIS_MODE_META[session.result.mode].shortLabel}
              </span>
              <span className="text-[11px] tm-subtle truncate max-w-28">
                ·{' '}
                {session.result.providerLabel ??
                  resolveProviderDescriptor(session.result.provider).shortName}
              </span>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                data-testid="trace-magnifier-toggle"
                title={magnifierEnabled ? '关闭局部放大镜' : '开启局部放大镜'}
                aria-pressed={magnifierEnabled}
                onClick={toggleMagnifierEnabled}
                className={`p-1.5 rounded-lg transition-colors ${
                  magnifierEnabled
                    ? 'bg-[var(--tm-surface-subtle)] text-[var(--tm-ink)]'
                    : 'tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
                }`}
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>

              {hasVectors && (
                <button
                  type="button"
                  data-testid="trace-vector-toggle"
                  title={vectorOverlayVisible ? '隐藏辅助矢量线' : '显示可拖动辅助矢量线'}
                  aria-pressed={vectorOverlayVisible}
                  onClick={toggleVectorOverlay}
                  className={`p-1.5 rounded-lg transition-colors ${
                    vectorOverlayVisible
                      ? 'bg-[var(--tm-surface-subtle)] text-[var(--tm-ink)]'
                      : 'tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
                  }`}
                >
                  <Spline className="w-3.5 h-3.5" />
                </button>
              )}

              {hasCustomOffsets && (
                <button
                  type="button"
                  data-testid="trace-reset-offsets"
                  title="还原手动拖移微调位置"
                  onClick={resetSessionOffsets}
                  className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                data-testid="trace-visibility-toggle"
                title={traceVisible ? '隐藏标注层' : '显示标注层'}
                aria-label={traceVisible ? '隐藏标注层' : '显示标注层'}
                onClick={toggleTraceVisible}
                className={`p-1.5 rounded-lg transition-colors ${
                  traceVisible
                    ? 'text-zinc-900 bg-zinc-900/[0.08] dark:text-zinc-100 dark:bg-white/[0.1]'
                    : 'text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {traceVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                data-testid="trace-clear-button"
                title="关闭解析结果"
                aria-label="关闭解析结果"
                onClick={() => clearPageTrace(activePageId)}
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Summary Diagnosis */}
          <div className="border-b tm-divider shrink-0">
            <button
              type="button"
              data-testid="diagnosis-toggle"
              onClick={() => setDiagnosisExpanded(!isDiagnosisExpanded)}
              className="w-full flex items-center justify-between px-3.5 py-2 text-[11px] font-medium tm-muted hover:bg-[var(--tm-surface-subtle)] transition-colors"
            >
              <span>诊断概览</span>
              {isDiagnosisExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 tm-subtle" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 tm-subtle" />
              )}
            </button>
            {isDiagnosisExpanded && (
              <div
                data-testid="diagnosis-content"
                className="px-3.5 pb-2.5 max-h-28 overflow-y-auto text-[11px] leading-relaxed tm-muted"
              >
                <RichMathText text={session.result.diagnosis} />
              </div>
            )}
          </div>

          {/* 3-Tier Socratic Scaffolding Switch */}
          <div className="px-3.5 py-2 border-b tm-divider shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium tm-muted">
                {adaptiveState.guidanceMode === 'socratic'
                  ? TIER_STAGE_LABEL[adaptiveState.unlockedTier]
                  : '引导方式'}
              </span>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--tm-surface-subtle)] shrink-0">
                <button
                  type="button"
                  data-testid="panel-mode-standard"
                  onClick={() => setGuidanceMode('standard')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${
                    guidanceMode === 'standard'
                      ? 'tm-pill-active'
                      : 'tm-muted hover:text-[var(--tm-ink)]'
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
                      ? 'tm-pill-active'
                      : 'tm-muted hover:text-[var(--tm-ink)]'
                  }`}
                >
                  苏格拉底
                </button>
              </div>
            </div>

            {adaptiveState.guidanceMode === 'socratic' && displaySlice && (
              <div
                data-testid="socratic-scaffolding-card"
                className="pt-1.5 border-t tm-divider space-y-1.5"
              >
                {displaySlice.currentTierHint && (
                  <div className="text-[11px] leading-relaxed">
                    “<RichMathText text={displaySlice.currentTierHint} inline />”
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] tm-subtle">
                    {displaySlice.hasMoreTiers ? '分阶提示' : '已全部解锁'}
                  </span>

                  {displaySlice.hasMoreTiers && (
                    <button
                      type="button"
                      data-testid="socratic-next-tier-button"
                      onClick={escalateTierManual}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg tm-pill-active text-[10px] font-medium hover:opacity-90 transition-opacity shrink-0"
                    >
                      <span>下一阶</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Linked Numbered Step Cards (① ② ③) */}
          <TraceStepCardList
            cards={stepCards}
            activeFocusStep={activeFocusStep}
            pinnedStepIndex={pinnedStepIndex}
            theme={theme}
            onHoverStep={setHoveredStepIndex}
            onSelectStep={(stepIndex) => {
              const nextPin = pinnedStepIndex === stepIndex ? null : stepIndex;
              setPinnedStepIndex(nextPin);
              jumpToStep(stepIndex, false);
            }}
            onAskStep={(card) => {
              prefillStepFollowUp({
                number: card.number,
                stepIndex: card.stepIndex,
                title: card.title,
              });
              const inputEl = document.querySelector<HTMLInputElement>(
                '[data-testid="ai-prompt-input"]',
              );
              inputEl?.focus();
            }}
          />

          {/* Multi-Turn Follow-Up Conversation Stream */}
          <TraceFollowUpList history={followUpHistory} />

          {/* Compact Vector Controls & Micro-Drill */}
          {(hasVectors || (practiceModeEnabled && deviatedSegments.length > 0)) && (
            <div className="px-3.5 py-2 space-y-2 border-t tm-divider shrink-0">
              {hasVectors && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="trace-play-pause"
                    title={isPlaying ? '暂停矢量演示' : '逐步播放矢量'}
                    onClick={() => togglePlay(totalSteps)}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded-lg bg-[var(--tm-surface-subtle)] text-[11px] font-medium hover:bg-[var(--tm-border)] shrink-0"
                  >
                    {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span>{isPlaying ? '暂停' : '演示'}</span>
                  </button>

                  <input
                    type="range"
                    data-testid="trace-opacity-slider"
                    aria-label="叠加层透明度"
                    min={15}
                    max={100}
                    value={traceOpacity}
                    onChange={(e) => setTraceOpacity(Number(e.target.value))}
                    className="tracemind-slider flex-1 bg-[var(--tm-border-strong)] text-[var(--tm-ink)]"
                  />

                  <span
                    data-testid="trace-step-counter"
                    className="text-[10px] font-mono tabular-nums tm-subtle shrink-0"
                  >
                    {totalSteps > 0 ? Math.min(currentStepIndex + 1, totalSteps) : 0}/{totalSteps}
                  </span>
                </div>
              )}

              {practiceModeEnabled && deviatedSegments.length > 0 && (
                <button
                  type="button"
                  data-testid="micro-drill-control-button"
                  aria-pressed={adaptiveState.microDrillActive}
                  onClick={() => toggleMicroDrill()}
                  className={`w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-medium transition-colors ${
                    adaptiveState.microDrillActive
                      ? 'tm-pill-active'
                      : 'bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)]'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>
                    {adaptiveState.microDrillActive
                      ? '退出 0.5x 慢放微练'
                      : '偏离段慢放微练 (0.5x)'}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Footer Action */}
          <div className="p-2.5 border-t tm-divider shrink-0">
            <button
              type="button"
              data-testid="commit-to-canvas-button"
              onClick={handleCommitToCanvas}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg tm-pill-active hover:opacity-90 text-xs font-medium transition-opacity"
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
