import { ArrowUp, Loader2, Sparkles, X } from 'lucide-react';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export function AiPromptBar() {
  const strokes = useCanvasStore((s) => s.strokes);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const theme = useCanvasStore((s) => s.theme);
  const { pageWidth, pageHeight } = resolveActivePageSize(pages, activePageId, viewportSize);

  const activeProviderLabel = useAiTraceStore((s) => s.activeProviderLabel);
  const supportsVision = useAiTraceStore((s) => s.supportsVision);
  const userPrompt = useAiTraceStore((s) => s.userPrompt);
  const scanStatus = useAiTraceStore((s) => s.scanStatus);
  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const scanIntentMode = useAiTraceStore((s) => s.scanIntentMode);
  const followUpTargetAnchor = useAiTraceStore((s) => s.followUpTargetAnchor);

  const setUserPrompt = useAiTraceStore((s) => s.setUserPrompt);
  const setScanIntentMode = useAiTraceStore((s) => s.setScanIntentMode);
  const setFollowUpTargetAnchor = useAiTraceStore((s) => s.setFollowUpTargetAnchor);
  const runScan = useAiTraceStore((s) => s.runScan);
  const cancelScan = useAiTraceStore((s) => s.cancelScan);

  const isScanning = scanStatus === 'scanning';
  const hasActiveSession = Boolean(sessionsByPage[activePageId]);
  const isFollowUpActive = hasActiveSession && scanIntentMode === 'follow-up';
  const isTextOnlyWarning = !supportsVision;

  const triggerScan = () => {
    if (isScanning) {
      cancelScan();
      return;
    }
    const activePage = pages.find((p) => p.id === activePageId);
    const trimmed = userPrompt.trim();
    const resolvedIntent =
      isFollowUpActive && trimmed.length > 0 ? 'follow-up' : 'new-scan';

    void runScan({
      pageId: activePageId,
      strokes,
      referenceImages: activePage?.referenceImages ?? [],
      width: pageWidth,
      height: pageHeight,
      theme,
      intent: resolvedIntent,
      followUpTarget: resolvedIntent === 'follow-up' ? followUpTargetAnchor : null,
    });
  };

  const isExpanded = userPrompt.length > 0 || isScanning || hasActiveSession;

  const placeholderText = isFollowUpActive
    ? '继续追问（如“第 ② 步为什么垂直？”或“换一种辅助线”）…'
    : isTextOnlyWarning
      ? `${activeProviderLabel} · 输入文本指令…`
      : '向 AI 提问或描述修改…';

  return (
    <form
      data-testid="ai-prompt-bar"
      onSubmit={(e) => {
        e.preventDefault();
        triggerScan();
      }}
      className={`pointer-events-auto flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-full tm-glass transition-all duration-200 ${
        isExpanded
          ? 'w-[480px] max-w-[94vw] opacity-100'
          : 'w-[252px] sm:w-[276px] max-w-[86vw] opacity-85 hover:opacity-100 focus-within:opacity-100 focus-within:w-[460px] focus-within:max-w-[92vw]'
      }`}
    >
      {hasActiveSession ? (
        <div
          data-testid="prompt-intent-toggle"
          className="inline-flex items-center p-0.5 rounded-full bg-[var(--tm-surface-subtle)] shrink-0"
        >
          <button
            type="button"
            data-testid="intent-follow-up"
            aria-pressed={isFollowUpActive}
            title="基于当前诊断与锚点上下文继续追问"
            onClick={() => setScanIntentMode('follow-up')}
            className={`px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors ${
              isFollowUpActive
                ? 'tm-pill-active'
                : 'tm-muted hover:text-[var(--tm-ink)]'
            }`}
          >
            追问
          </button>
          <button
            type="button"
            data-testid="intent-new-scan"
            aria-pressed={!isFollowUpActive}
            title="清除旧对话，重新全图扫描并覆盖会话"
            onClick={() => setScanIntentMode('new-scan')}
            className={`px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors ${
              !isFollowUpActive
                ? 'tm-pill-active'
                : 'tm-muted hover:text-[var(--tm-ink)]'
            }`}
          >
            重扫
          </button>
        </div>
      ) : (
        <Sparkles className="w-3.5 h-3.5 tm-subtle shrink-0 ml-0.5" />
      )}

      <input
        type="text"
        data-testid="ai-prompt-input"
        aria-label="AI 提示词输入框"
        value={userPrompt}
        onChange={(e) => setUserPrompt(e.target.value)}
        placeholder={placeholderText}
        className="flex-1 min-w-0 bg-transparent text-xs outline-none placeholder:text-[var(--tm-ink-subtle)]"
      />

      {userPrompt.length > 0 && (
        <button
          type="button"
          aria-label="清空提示词"
          onClick={() => {
            setUserPrompt('');
            setFollowUpTargetAnchor(null);
          }}
          className="w-5 h-5 rounded-full flex items-center justify-center tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] shrink-0 transition-colors"
        >
          <X className="w-3 h-3" />
        </button>
      )}

      <button
        type="submit"
        data-testid="ai-prompt-submit"
        title={
          isScanning
            ? '取消扫描'
            : isFollowUpActive && userPrompt.trim().length > 0
              ? '发送追问 (Enter)'
              : '发送指令并扫描画布 (Enter)'
        }
        className={`w-7 h-7 rounded-full flex items-center justify-center transition-all shrink-0 ${
          isScanning
            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            : 'tm-pill-active hover:opacity-90'
        }`}
      >
        {isScanning ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <ArrowUp className="w-3.5 h-3.5" />
        )}
      </button>
    </form>
  );
}
