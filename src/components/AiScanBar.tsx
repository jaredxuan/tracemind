import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Sparkles, X } from 'lucide-react';
import {
  ANALYSIS_MODE_META,
  ANALYSIS_MODE_ORDER,
} from '../core/ai/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { SaveStatusIndicator } from './SaveStatusIndicator.tsx';

export function AiScanBar() {
  const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);

  const strokes = useCanvasStore((s) => s.strokes);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const theme = useCanvasStore((s) => s.theme);
  const { pageWidth, pageHeight } = resolveActivePageSize(
    pages,
    activePageId,
    viewportSize,
  );

  const activeProviderLabel = useAiTraceStore((s) => s.activeProviderLabel);
  const model = useAiTraceStore((s) => s.model);
  const analysisMode = useAiTraceStore((s) => s.analysisMode);
  const isConfigured = useAiTraceStore((s) => s.isConfigured);
  const supportsVision = useAiTraceStore((s) => s.supportsVision);
  const scanStatus = useAiTraceStore((s) => s.scanStatus);
  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);

  const setAnalysisMode = useAiTraceStore((s) => s.setAnalysisMode);
  const openSettings = useAiTraceStore((s) => s.openSettings);
  const runScan = useAiTraceStore((s) => s.runScan);
  const cancelScan = useAiTraceStore((s) => s.cancelScan);

  const isScanning = scanStatus === 'scanning';
  const hasActiveSession = Boolean(sessionsByPage[activePageId]);
  const modeMeta = ANALYSIS_MODE_META[analysisMode];

  useEffect(() => {
    if (!isModeMenuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setIsModeMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [isModeMenuOpen]);

  const handleScanClick = () => {
    if (isScanning) {
      cancelScan();
      return;
    }
    const activePage = pages.find((p) => p.id === activePageId);
    void runScan({
      pageId: activePageId,
      strokes,
      referenceImages: activePage?.referenceImages ?? [],
      width: pageWidth,
      height: pageHeight,
      theme,
      intent: 'new-scan',
    });
  };

  return (
    <div className="fixed top-3.5 right-3.5 z-30 flex items-center gap-1.5 max-w-[calc(100vw-2rem)]">
      {/* Compact AI Mode & Scan Action Pill */}
      <div className="flex items-center gap-0.5 p-1 rounded-full tm-glass transition-colors duration-200">
        {/* Compact Mode Dropdown */}
        <div ref={modeMenuRef} className="relative">
          <button
            type="button"
            data-testid="ai-mode-trigger"
            title={`推理模式：${modeMeta.label}`}
            aria-expanded={isModeMenuOpen}
            onClick={() => setIsModeMenuOpen((prev) => !prev)}
            className="flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors whitespace-nowrap"
          >
            <span>{modeMeta.shortLabel}</span>
            <ChevronDown
              className={`w-3 h-3 tm-subtle transition-transform ${
                isModeMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isModeMenuOpen && (
            <div
              role="menu"
              aria-label="AI 推理模式"
              className="absolute right-0 mt-2 w-36 rounded-2xl tm-glass p-1"
            >
              {ANALYSIS_MODE_ORDER.map((mode) => {
                const meta = ANALYSIS_MODE_META[mode];
                const active = analysisMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    data-testid={`mode-${mode}`}
                    onClick={() => {
                      setAnalysisMode(mode);
                      setIsModeMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs transition-colors ${
                      active
                        ? 'tm-pill-active font-medium'
                        : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
                    }`}
                  >
                    <span>{meta.shortLabel}</span>
                    {active && <Check className="w-3 h-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="w-px h-3.5 mx-0.5 bg-[var(--tm-border)]" />

        {/* Quiet Model Status Trigger -> Opens Settings AI Tab */}
        <button
          type="button"
          data-testid="model-status-pill"
          title={`模型：${activeProviderLabel} · ${model}（${supportsVision ? '支持识图' : '纯文本'}）· 点击配置`}
          onClick={() => openSettings(undefined, 'ai')}
          className="flex items-center gap-1.5 h-7 px-2 rounded-full text-[11px] font-medium tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
        >
          <span
            data-testid="api-key-indicator"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isConfigured ? 'bg-[var(--tm-studio)]' : 'bg-amber-600/80'
            }`}
          />
          <span
            data-testid="active-provider-badge"
            className="hidden sm:inline max-w-20 truncate"
          >
            {activeProviderLabel}
          </span>
        </button>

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
          className={`flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-medium transition-all whitespace-nowrap ${
            isScanning
              ? 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
              : 'tm-pill-active hover:opacity-90'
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
              <span>{hasActiveSession ? '重扫全图' : 'AI 扫描'}</span>
            </>
          )}
        </button>
      </div>

      <SaveStatusIndicator />
    </div>
  );
}
