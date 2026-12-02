import { useEffect, useState } from 'react';
import { Download, FolderKanban, X } from 'lucide-react';
import type { PaperBackground, Stroke } from '../core/canvas/index.ts';
import {
  serializeWorkspaceBackup,
  triggerBlobDownload,
} from '../core/export/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { WorkspaceExportTab } from './workspace/WorkspaceExportTab.tsx';
import { WorkspaceFilesTab } from './workspace/WorkspaceFilesTab.tsx';
import type { ManagerStatusBanner } from './workspace/workspaceShared.ts';

export function WorkspaceManagerModal() {
  const isOpen = useCanvasStore((s) => s.isWorkspaceManagerOpen);
  if (!isOpen) {
    return null;
  }
  return <WorkspaceManagerDialog />;
}

function WorkspaceManagerDialog() {
  const activeTab = useCanvasStore((s) => s.workspaceManagerTab);
  const closeWorkspaceManager = useCanvasStore((s) => s.closeWorkspaceManager);
  const openWorkspaceManager = useCanvasStore((s) => s.openWorkspaceManager);

  const activePageId = useCanvasStore((s) => s.activePageId);
  const pages = useCanvasStore((s) => s.pages);
  const folders = useCanvasStore((s) => s.folders);
  const strokes = useCanvasStore((s) => s.strokes);
  const defaultNewPageBackground = useCanvasStore((s) => s.defaultNewPageBackground);
  const loadAllPagesStrokesForPreview = useCanvasStore(
    (s) => s.loadAllPagesStrokesForPreview,
  );

  const activePage = pages.find((p) => p.id === activePageId);
  const initialNewFileBg: PaperBackground =
    defaultNewPageBackground === 'inherit'
      ? (activePage?.background ?? 'dots')
      : defaultNewPageBackground;

  const [exportPageId, setExportPageId] = useState(activePageId);
  const [allStrokesByPage, setAllStrokesByPage] = useState<Record<string, Stroke[]>>(() =>
    activePageId ? { [activePageId]: [...strokes] } : {},
  );
  const [statusBanner, setStatusBanner] = useState<ManagerStatusBanner | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadAllPagesStrokesForPreview()
      .then((grouped) => {
        if (!cancelled) {
          setAllStrokesByPage(grouped);
        }
      })
      .catch(() => {
        // Keep active page snapshot fallback on storage preview failure
      });
    return () => {
      cancelled = true;
    };
  }, [loadAllPagesStrokesForPreview]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeWorkspaceManager();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeWorkspaceManager]);

  const effectiveStrokesByPage = activePageId
    ? { ...allStrokesByPage, [activePageId]: [...strokes] }
    : allStrokesByPage;

  const handleExportAllWorkspaceJson = async () => {
    let grouped = effectiveStrokesByPage;
    try {
      grouped = await loadAllPagesStrokesForPreview();
    } catch {
      grouped = effectiveStrokesByPage;
    }
    const entries = pages.map((page) => ({
      page,
      strokes: grouped[page.id] ?? [],
    }));
    const json = serializeWorkspaceBackup(entries, 'workspace', folders);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      `tracemind-workspace-${stamp}.tracemind.json`,
    );
    setStatusBanner({
      kind: 'success',
      text: `已导出完整工程备份（${folders.length} 个文件夹 · ${pages.length} 页）`,
    });
  };

  return (
    <div
      data-testid="workspace-manager-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-manager-title"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          closeWorkspaceManager();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-4xl rounded-2xl tm-modal max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header & Tab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b tm-divider shrink-0">
          <div className="flex items-center gap-2.5">
            <FolderKanban className="w-4 h-4 tm-muted" />
            <h2 id="workspace-manager-title" className="text-sm font-medium">
              工作区与导出
            </h2>
            <span className="text-[11px] tm-subtle tabular-nums">
              {folders.length} 目录 · {pages.length} 页
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-full bg-[var(--tm-surface-subtle)]">
              <button
                type="button"
                data-testid="manager-tab-files"
                onClick={() => openWorkspaceManager('files')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  activeTab === 'files'
                    ? 'tm-pill-active'
                    : 'tm-muted hover:text-[var(--tm-ink)]'
                }`}
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span>目录</span>
              </button>
              <button
                type="button"
                data-testid="manager-tab-export"
                onClick={() => openWorkspaceManager('export')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  activeTab === 'export'
                    ? 'tm-pill-active'
                    : 'tm-muted hover:text-[var(--tm-ink)]'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>导出</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="workspace-manager-close"
              aria-label="关闭窗口"
              onClick={closeWorkspaceManager}
              className="w-7 h-7 rounded-full flex items-center justify-center tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status Toast Banner */}
        {statusBanner && (
          <div
            data-testid="manager-status-banner"
            className={`mx-6 mt-3 px-3 py-2 rounded-xl text-xs font-medium shrink-0 ${
              statusBanner.kind === 'success'
                ? 'tm-studio-badge'
                : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
            }`}
          >
            {statusBanner.text}
          </div>
        )}

        {activeTab === 'files' ? (
          <WorkspaceFilesTab
            allStrokesByPage={effectiveStrokesByPage}
            initialNewFileBg={initialNewFileBg}
            initialNewFileFolderId={activePage?.folderId ?? ''}
            onUpdateAllStrokes={setAllStrokesByPage}
            onExportAllWorkspaceJson={handleExportAllWorkspaceJson}
            onSelectPageForExport={(pageId) => {
              setExportPageId(pageId);
              openWorkspaceManager('export');
            }}
            onStatusBanner={setStatusBanner}
            onCloseModal={closeWorkspaceManager}
          />
        ) : (
          <WorkspaceExportTab
            exportPageId={exportPageId}
            allStrokesByPage={effectiveStrokesByPage}
            onChangeExportPageId={setExportPageId}
            onExportAllWorkspaceJson={handleExportAllWorkspaceJson}
            onStatusBanner={setStatusBanner}
          />
        )}
      </div>
    </div>
  );
}
