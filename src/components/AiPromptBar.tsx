import { ArrowUp, Loader2, Sparkles, X } from 'lucide-react';
import { ANALYSIS_MODE_META } from '../core/ai/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export function AiPromptBar() {
  const strokes = useCanvasStore((s) => s.strokes);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const theme = useCanvasStore((s) => s.theme);
  const includeTelemetryDigest = useCanvasStore((s) => s.includeTelemetryDigest);

  const activeProviderLabel = useAiTraceStore((s) => s.activeProviderLabel);
  const supportsVision = useAiTraceStore((s) => s.supportsVision);
  const analysisMode = useAiTraceStore((s) => s.analysisMode);
  const guidanceMode = useAiTraceStore((s) => s.guidanceMode);
  const userPrompt = useAiTraceStore((s) => s.userPrompt);
  const scanStatus = useAiTraceStore((s) => s.scanStatus);

  const setGuidanceMode = useAiTraceStore((s) => s.setGuidanceMode);
  const setUserPrompt = useAiTraceStore((s) => s.setUserPrompt);
  const runScan = useAiTraceStore((s) => s.runScan);
  const cancelScan = useAiTraceStore((s) => s.cancelScan);

  const isScanning = scanStatus === 'scanning';
  const modeMeta = ANALYSIS_MODE_META[analysisMode];
  const isTextOnlyWarning = !supportsVision;

  const triggerScan = () => {
    if (isScanning) {
      cancelScan();
      return;
    }
    void runScan({
      pageId: activePageId,
      strokes,
      width: viewportSize.width,
      height: viewportSize.height,
      theme,
      includeTelemetryDigest,
    });
  };

  return (
    <form
      data-testid="ai-prompt-bar"
      onSubmit={(e) => {
        e.preventDefault();
        triggerScan();
      }}
      className="pointer-events-auto w-full max-w-[680px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl border border-zinc-200/90 bg-white/90 text-zinc-800 shadow-lg shadow-zinc-900/8 backdrop-blur-xl transition-colors duration-200 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:text-zinc-100 dark:shadow-black/40"
    >
      {/* Guidance Mode Switch: Standard (Full Steps) vs Socratic (3-Tier Anti-Spoiler) */}
      <div
        role="group"
        aria-label="教学引导模式"
        className="inline-flex items-center p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/90 shrink-0"
      >
        <button
          type="button"
          data-testid="guidance-mode-standard"
          aria-pressed={guidanceMode === 'standard'}
          title="标准模式：直接完整呈现 AI 推导步骤与标注"
          onClick={() => setGuidanceMode('standard')}
          className={`h-6 px-2 rounded-lg text-[10px] font-medium transition-colors ${
            guidanceMode === 'standard'
              ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          标准
        </button>
        <button
          type="button"
          data-testid="guidance-mode-socratic"
          aria-pressed={guidanceMode === 'socratic'}
          title="苏格拉底模式：仅先展示 Tier 1 破题锚点与启发问句，随你的书写动态解锁下一层"
          onClick={() => setGuidanceMode('socratic')}
          className={`h-6 px-2 rounded-lg text-[10px] font-medium transition-colors ${
            guidanceMode === 'socratic'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          苏格拉底
        </button>
      </div>

      <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0 ml-0.5" />

      <input
        type="text"
        data-testid="ai-prompt-input"
        aria-label="AI 提示词输入框"
        value={userPrompt}
        onChange={(e) => setUserPrompt(e.target.value)}
        placeholder={
          isTextOnlyWarning
            ? `${activeProviderLabel} 当前为纯文本模型（不可识图），可输入文字指令或切换视觉模型…`
            : `输入 AI 提示词（如：${modeMeta.quickPrompts[0]}）…`
        }
        className="flex-1 min-w-0 bg-transparent text-xs outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
      />

      {userPrompt.length > 0 && (
        <button
          type="button"
          aria-label="清空提示词"
          onClick={() => setUserPrompt('')}
          className="w-5 h-5 rounded-full flex items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 shrink-0"
        >
          <X className="w-3 h-3" />
        </button>
      )}

      <button
        type="submit"
        data-testid="ai-prompt-submit"
        title={isScanning ? '取消扫描' : '发送指令并扫描画布 (Enter)'}
        className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-xl text-[11px] font-medium transition-colors shrink-0 ${
          isScanning
            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            : 'bg-indigo-600 text-white hover:bg-indigo-500 shadow-xs'
        }`}
      >
        {isScanning ? (
          <>
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>扫描中</span>
          </>
        ) : (
          <>
            <span>发送</span>
            <ArrowUp className="w-3 h-3" />
          </>
        )}
      </button>
    </form>
  );
}
