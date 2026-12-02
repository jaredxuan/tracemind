import { useEffect } from 'react';
import { KeyRound, PenTool, Settings2, X } from 'lucide-react';
import type { PaperBackground } from '../core/canvas/index.ts';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { AiProviderSettingsTab } from './settings/AiProviderSettingsTab.tsx';
import { CanvasPreferencesTab } from './settings/CanvasPreferencesTab.tsx';

export function SettingsModal() {
  const isOpen = useAiTraceStore((s) => s.isSettingsOpen);
  const settingsTab = useAiTraceStore((s) => s.settingsTab);
  const setSettingsTab = useAiTraceStore((s) => s.setSettingsTab);
  const settingsTargetProvider = useAiTraceStore((s) => s.settingsTargetProvider);
  const activeProvider = useAiTraceStore((s) => s.activeProvider);
  const closeSettings = useAiTraceStore((s) => s.closeSettings);

  const activePageId = useCanvasStore((s) => s.activePageId);
  const pages = useCanvasStore((s) => s.pages);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const strokes = useCanvasStore((s) => s.strokes);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeSettings, isOpen]);

  if (!isOpen) {
    return null;
  }

  const activePage = pages.find((p) => p.id === activePageId);
  const currentBg: PaperBackground = activePage?.background ?? 'dots';
  const { pageWidth, pageHeight } = resolveActivePageSize(pages, activePageId, viewportSize);
  const initialProvider = settingsTargetProvider ?? activeProvider;

  return (
    <div
      data-testid="unified-settings-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unified-settings-title"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          closeSettings();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-3xl rounded-2xl tm-modal max-h-[92vh] flex flex-col overflow-hidden">
        {/* Unified Modal Header + Dual Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b tm-divider shrink-0">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 tm-muted" />
            <h2 id="unified-settings-title" className="text-sm font-medium">
              设置
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="设置分类标签页"
              className="flex items-center gap-1 p-0.5 rounded-full bg-[var(--tm-surface-subtle)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'ai'}
                data-testid="settings-tab-ai"
                onClick={() => setSettingsTab('ai')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  settingsTab === 'ai'
                    ? 'tm-pill-active'
                    : 'tm-muted hover:text-[var(--tm-ink)]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>AI 模型与接口</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'canvas'}
                data-testid="settings-tab-canvas"
                onClick={() => setSettingsTab('canvas')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  settingsTab === 'canvas'
                    ? 'tm-pill-active'
                    : 'tm-muted hover:text-[var(--tm-ink)]'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>画布与偏好</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="settings-modal-close"
              aria-label="关闭设置"
              onClick={closeSettings}
              className="w-7 h-7 rounded-full flex items-center justify-center tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          hidden={settingsTab !== 'ai'}
          className={
            settingsTab === 'ai'
              ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
              : 'hidden'
          }
        >
          <AiProviderSettingsTab
            key={initialProvider}
            initialProvider={initialProvider}
            activePageId={activePageId}
            pageWidth={pageWidth}
            pageHeight={pageHeight}
            baselineStrokeIds={strokes.map((s) => s.id)}
            onClose={closeSettings}
          />
        </div>

        <div
          hidden={settingsTab !== 'canvas'}
          className={
            settingsTab === 'canvas'
              ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
              : 'hidden'
          }
        >
          <CanvasPreferencesTab
            pageWidth={pageWidth}
            pageHeight={pageHeight}
            currentBg={currentBg}
            onClose={closeSettings}
          />
        </div>
      </div>
    </div>
  );
}
