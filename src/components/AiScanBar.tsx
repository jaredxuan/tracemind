import { Loader2, Sparkles, X } from 'lucide-react';
import {
  ANALYSIS_MODE_META,
  ANALYSIS_MODE_ORDER,
} from '../core/ai/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { SaveStatusIndicator } from './SaveStatusIndicator.tsx';

export function AiScanBar() {
  const strokes = useCanvasStore((s) => s.strokes);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const theme = useCanvasStore((s) => s.theme);
  const includeTelemetryDigest = useCanvasStore((s) => s.includeTelemetryDigest);

  const activeProviderLabel = useAiTraceStore((s) => s.activeProviderLabel);
  const model = useAiTraceStore((s) => s.model);
  const analysisMode = useAiTraceStore((s) => s.analysisMode);
  const isConfigured = useAiTraceStore((s) => s.isConfigured);
  const supportsVision = useAiTraceStore((s) => s.supportsVision);
  const scanStatus = useAiTraceStore((s) => s.scanStatus);

  const setAnalysisMode = useAiTraceStore((s) => s.setAnalysisMode);
  const openSettings = useAiTraceStore((s) => s.openSettings);
  const runScan = useAiTraceStore((s) => s.runScan);
  const cancelScan = useAiTraceStore((s) => s.cancelScan);

  const isScanning = scanStatus === 'scanning';
  const modeMeta = ANALYSIS_MODE_META[analysisMode];

  const handleScanClick = () => {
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
    <div className="fixed top-4 right-4 z-30 flex flex-wrap justify-end items-center gap-2 max-w-[calc(100vw-2rem)]">
      {/* AI Mode & Scan Action Capsule */}
      <div className="flex items-center gap-1 p-1 rounded-2xl border border-zinc-200/90 bg-white/90 text-zinc-800 shadow-md shadow-zinc-900/5 backdrop-blur-xl transition-colors duration-200 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:text-zinc-100 dark:shadow-black/40">
        {/* 3-Mode Segmented Switch (Default: 通用问答 leftmost) */}
        <div
          role="group"
          aria-label="AI 推理模式"
          className="flex items-center gap-0.5 bg-zinc-100 dark:bg-zinc-800/80 p-0.5 rounded-xl"
        >
          {ANALYSIS_MODE_ORDER.map((mode) => {
            const meta = ANALYSIS_MODE_META[mode];
            const active = analysisMode === mode;
            return (
              <button
                key={mode}
                type="button"
                data-testid={`mode-${mode}`}
                title={meta.label}
                aria-pressed={active}
                onClick={() => setAnalysisMode(mode)}
                className={`px-2 py-1 rounded-[10px] text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                {meta.shortLabel}
              </button>
            );
          })}
        </div>

        {/* AI Scan Primary Trigger */}
        <button
          type="button"
          data-testid="ai-scan-button"
          onClick={handleScanClick}
          title={
            isScanning
              ? '点击取消本次 AI 扫描'
              : `使用 ${activeProviderLabel} · ${modeMeta.label} 扫描画布`
          }
          className={`flex items-center gap-1.5 h-7 px-3 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
            isScanning
              ? 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
              : 'bg-indigo-600 text-white hover:bg-indigo-500 shadow-xs'
          }`}
        >
          {isScanning ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>扫描中</span>
              <X className="w-3 h-3 ml-0.5 opacity-80" />
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI 扫描</span>
            </>
          )}
        </button>

        {/* Lightweight Current Model Status Pill -> Opens Unified Settings Modal (Tab A) */}
        <button
          type="button"
          data-testid="model-status-pill"
          title={`当前模型：${activeProviderLabel} · ${model}（点击进入 AI 模型与接口设置）`}
          onClick={() => openSettings(undefined, 'ai')}
          className="flex items-center gap-1.5 h-7 px-2.5 rounded-xl text-[11px] font-medium text-zinc-700 bg-zinc-100/80 hover:bg-zinc-200/80 dark:text-zinc-200 dark:bg-zinc-800/80 dark:hover:bg-zinc-700/80 transition-colors max-w-44"
        >
          <span
            data-testid="api-key-indicator"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isConfigured ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
          />
          <span
            data-testid="active-provider-badge"
            className="truncate"
          >
            {activeProviderLabel}
          </span>
          <span className="hidden xl:inline text-[10px] font-mono text-zinc-400 truncate max-w-20">
            {model}
          </span>
          <span
            className={`hidden sm:inline text-[9px] px-1 py-0.5 rounded font-medium shrink-0 ${
              supportsVision
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            {supportsVision ? '识图' : '文本'}
          </span>
        </button>
      </div>

      <SaveStatusIndicator />
    </div>
  );
}
