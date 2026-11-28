import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, Settings, Sparkles, X } from 'lucide-react';
import {
  ANALYSIS_MODE_META,
  ANALYSIS_MODE_ORDER,
  loadProviderConfig,
} from '../core/ai/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { SaveStatusIndicator } from './SaveStatusIndicator.tsx';

export function AiScanBar() {
  const strokes = useCanvasStore((s) => s.strokes);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const theme = useCanvasStore((s) => s.theme);

  const providersList = useAiTraceStore((s) => s.providersList);
  const activeProvider = useAiTraceStore((s) => s.activeProvider);
  const activeProviderLabel = useAiTraceStore((s) => s.activeProviderLabel);
  const analysisMode = useAiTraceStore((s) => s.analysisMode);
  const isConfigured = useAiTraceStore((s) => s.isConfigured);
  const supportsVision = useAiTraceStore((s) => s.supportsVision);
  const scanStatus = useAiTraceStore((s) => s.scanStatus);

  const setAnalysisMode = useAiTraceStore((s) => s.setAnalysisMode);
  const setActiveProvider = useAiTraceStore((s) => s.setActiveProvider);
  const openSettings = useAiTraceStore((s) => s.openSettings);
  const runScan = useAiTraceStore((s) => s.runScan);
  const cancelScan = useAiTraceStore((s) => s.cancelScan);

  const [isProviderMenuOpen, setIsProviderMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isScanning = scanStatus === 'scanning';
  const modeMeta = ANALYSIS_MODE_META[analysisMode];

  useEffect(() => {
    if (!isProviderMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsProviderMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [isProviderMenuOpen]);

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

        {/* Quick Provider Switcher & Settings */}
        <div ref={menuRef} className="relative flex items-center gap-0.5">
          <button
            type="button"
            data-testid="provider-quick-switcher"
            title={`当前服务商: ${activeProviderLabel}${!supportsVision ? '（纯文本）' : ''}`}
            onClick={() => setIsProviderMenuOpen((prev) => !prev)}
            className="hidden sm:flex items-center gap-1 h-7 px-2 rounded-xl text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
          >
            <span
              data-testid="api-key-indicator"
              className={`w-1.5 h-1.5 rounded-full ${
                isConfigured ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <span data-testid="active-provider-badge" className="max-w-16 truncate">
              {activeProviderLabel}
            </span>
            <ChevronDown className="w-3 h-3 text-zinc-400" />
          </button>

          <button
            type="button"
            data-testid="api-settings-trigger"
            title="AI 模型服务商与接口设置"
            aria-label="AI 接口设置"
            onClick={() => {
              setIsProviderMenuOpen(false);
              openSettings();
            }}
            className="w-7 h-7 rounded-xl flex items-center justify-center text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white transition-colors shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          {isProviderMenuOpen && (
            <div
              data-testid="provider-quick-menu"
              className="absolute right-0 top-full mt-2 w-60 rounded-2xl border border-zinc-200/90 bg-white/95 p-2 shadow-xl shadow-zinc-900/10 backdrop-blur-xl dark:border-zinc-700/80 dark:bg-zinc-900/95 dark:shadow-black/50 z-40"
            >
              <div className="px-2 py-1 text-[10px] font-medium text-zinc-400 dark:text-zinc-500">
                快速切换模型服务商
              </div>
              <div className="max-h-64 overflow-y-auto space-y-0.5 mt-1">
                {providersList.map((item) => {
                  const cfg = loadProviderConfig(item.id);
                  const isActive = item.id === activeProvider;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`quick-provider-${item.id}`}
                      onClick={() => {
                        setIsProviderMenuOpen(false);
                        if (cfg.isConfigured) {
                          setActiveProvider(item.id);
                        } else {
                          openSettings(item.id);
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs transition-colors ${
                        isActive
                          ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                          : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            cfg.isConfigured ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-600'
                          }`}
                        />
                        <span className="truncate font-medium">{item.shortName}</span>
                      </span>
                      <span className="text-[10px] opacity-70 shrink-0">
                        {cfg.isConfigured
                          ? cfg.supportsVision
                            ? '识图'
                            : '纯文本'
                          : '去配置'}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsProviderMenuOpen(false);
                  openSettings();
                }}
                className="mt-1.5 w-full text-center py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition-colors"
              >
                管理 / 自定义服务商...
              </button>
            </div>
          )}
        </div>
      </div>

      <SaveStatusIndicator />
    </div>
  );
}
