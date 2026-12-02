import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Folder,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { PageDocument } from '../core/canvas/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export function PageSwitcher() {
  const folders = useCanvasStore((s) => s.folders);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);

  const createFolder = useCanvasStore((s) => s.createFolder);
  const toggleFolderExpanded = useCanvasStore((s) => s.toggleFolderExpanded);
  const createPage = useCanvasStore((s) => s.createPage);
  const launchInteractiveDemoPage = useCanvasStore((s) => s.launchInteractiveDemoPage);
  const switchPage = useCanvasStore((s) => s.switchPage);
  const renamePage = useCanvasStore((s) => s.renamePage);
  const deletePage = useCanvasStore((s) => s.deletePage);
  const openWorkspaceManager = useCanvasStore((s) => s.openWorkspaceManager);

  const isSettingsOpen = useAiTraceStore((s) => s.isSettingsOpen);
  const openSettings = useAiTraceStore((s) => s.openSettings);

  const [isOpen, setIsOpen] = useState(false);
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const skipBlurCommitRef = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeIndex = Math.max(
    0,
    pages.findIndex((page) => page.id === activePageId),
  );
  const activePage = pages[activeIndex];
  const activeFolder = useMemo(
    () =>
      activePage?.folderId
        ? folders.find((f) => f.id === activePage.folderId)
        : undefined,
    [activePage?.folderId, folders],
  );

  const { pagesByFolder, rootPages } = useMemo(() => {
    const map: Record<string, PageDocument[]> = {};
    const roots: PageDocument[] = [];
    for (const page of pages) {
      if (page.folderId && folders.some((f) => f.id === page.folderId)) {
        const list = map[page.folderId];
        if (list) {
          list.push(page);
        } else {
          map[page.folderId] = [page];
        }
      } else {
        roots.push(page);
      }
    }
    return { pagesByFolder: map, rootPages: roots };
  }, [folders, pages]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setEditingPageId(null);
        setIsCreatingFolder(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  const commitRename = async () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    if (!editingPageId) return;
    const targetId = editingPageId;
    const nextTitle = draftTitle;
    setEditingPageId(null);
    await renamePage(targetId, nextTitle);
  };

  const handleQuickCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    await createFolder(trimmed);
    setNewFolderName('');
    setIsCreatingFolder(false);
  };

  const renderPageRow = (page: PageDocument) => {
    const isActive = page.id === activePageId;
    const isEditing = editingPageId === page.id;

    return (
      <div
        key={page.id}
        data-testid={`page-item-${page.id}`}
        className={`group flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs transition-colors ${
          isActive
            ? 'tm-pill-active'
            : 'hover:bg-[var(--tm-surface-subtle)]'
        }`}
      >
        {isEditing ? (
          <form
            className="flex-1 flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void commitRename();
            }}
          >
            <input
              autoFocus
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={() => void commitRename()}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  skipBlurCommitRef.current = true;
                  setEditingPageId(null);
                }
              }}
              className="w-full px-1.5 py-0.5 rounded bg-[var(--tm-surface-solid)] text-[var(--tm-ink)] text-xs outline-none border border-[var(--tm-border-strong)]"
            />
            <button
              type="submit"
              aria-label="确认重命名"
              className="p-0.5 text-emerald-500"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                void switchPage(page.id);
                setIsOpen(false);
              }}
              className="flex-1 flex items-center gap-1.5 text-left truncate"
            >
              <span className="truncate font-medium">{page.title}</span>
            </button>

            <button
              type="button"
              title="重命名页面"
              aria-label={`重命名 ${page.title}`}
              onClick={() => {
                skipBlurCommitRef.current = false;
                setEditingPageId(page.id);
                setDraftTitle(page.title);
              }}
              className={`p-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity ${
                isActive
                  ? 'hover:bg-white/15 dark:hover:bg-black/10'
                  : 'hover:bg-zinc-200 dark:hover:bg-zinc-700'
              }`}
            >
              <Pencil className="w-3 h-3" />
            </button>

            <button
              type="button"
              title="删除页面"
              aria-label={`删除 ${page.title}`}
              disabled={pages.length <= 1}
              onClick={() => {
                void deletePage(page.id);
              }}
              className={`p-1 rounded-lg transition-opacity ${
                pages.length <= 1
                  ? 'opacity-20 cursor-not-allowed'
                  : 'opacity-0 group-hover:opacity-100 hover:text-rose-500'
              }`}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </>
        )}
      </div>
    );
  };

  return (
    <div ref={containerRef} className="fixed top-3.5 left-3.5 z-30 max-w-[calc(100vw-2rem)]">
      <div className="flex items-center gap-0.5 p-1 rounded-full tm-glass transition-colors duration-200">
        {/* Active Page Dropdown Trigger */}
        <button
          type="button"
          data-testid="page-switcher-trigger"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium hover:bg-[var(--tm-surface-subtle)] transition-colors"
        >
          <Layers className="w-3.5 h-3.5 tm-muted shrink-0" />
          {activeFolder && (
            <span className="hidden xl:inline text-[11px] tm-subtle max-w-20 truncate">
              {activeFolder.name} /
            </span>
          )}
          <span className="max-w-24 sm:max-w-32 truncate">
            {activePage?.title ?? '第 1 页'}
          </span>
          <span className="text-[11px] tabular-nums tm-subtle">
            {pages.length > 0 ? `${activeIndex + 1}/${pages.length}` : '1/1'}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 tm-subtle transition-transform ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {/* Quick Create Page Icon */}
        <button
          type="button"
          data-testid="page-create-quick"
          title="新建画布页"
          aria-label="新建画布页"
          onClick={() => {
            void createPage();
          }}
          className="w-7 h-7 rounded-full flex items-center justify-center tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-3.5 mx-0.5 bg-[var(--tm-border)]" />

        {/* File Manager Modal Trigger */}
        <button
          type="button"
          data-testid="workspace-manager-trigger"
          title="文件管理"
          aria-label="文件管理"
          onClick={() => {
            setIsOpen(false);
            openWorkspaceManager('files');
          }}
          className="w-7 h-7 rounded-full flex items-center justify-center tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
        >
          <FolderKanban className="w-3.5 h-3.5" />
        </button>

        {/* Export Center Modal Trigger */}
        <button
          type="button"
          data-testid="export-center-trigger"
          title="导出 PNG / SVG / 备份"
          aria-label="导出"
          onClick={() => {
            setIsOpen(false);
            openWorkspaceManager('export');
          }}
          className="w-7 h-7 rounded-full flex items-center justify-center tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
        </button>

        {/* Unified Settings Modal Trigger */}
        <button
          type="button"
          data-testid="unified-settings-trigger"
          title="偏好与模型设置"
          aria-label="设置"
          onClick={() => {
            setIsOpen(false);
            openSettings(undefined, 'canvas');
          }}
          className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
            isSettingsOpen
              ? 'tm-pill-active'
              : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Folder-Aware Pages Popover Drawer */}
      {isOpen && (
        <div
          data-testid="page-switcher-menu"
          className="mt-2 w-72 rounded-2xl tm-glass p-2"
        >
          <div className="flex items-center justify-between px-2 py-1 mb-1">
            <span className="text-[11px] font-medium tm-muted">
              {folders.length} 个文件夹 · {pages.length} 页
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="dropdown-new-folder-toggle"
                onClick={() => setIsCreatingFolder((prev) => !prev)}
                title="新建文件夹"
                className="inline-flex items-center gap-0.5 text-[11px] font-medium tm-muted hover:text-[var(--tm-ink)] transition-colors"
              >
                <FolderPlus className="w-3 h-3" />
                <span>建文件夹</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  openWorkspaceManager('files');
                }}
                className="text-[11px] font-medium text-[var(--tm-studio)] hover:opacity-80 transition-opacity"
              >
                管理
              </button>
            </div>
          </div>

          {isCreatingFolder && (
            <form
              onSubmit={(e) => void handleQuickCreateFolder(e)}
              className="flex items-center gap-1 px-1 mb-2"
            >
              <input
                autoFocus
                type="text"
                data-testid="dropdown-new-folder-input"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="文件夹名称…"
                className="flex-1 px-2.5 py-1 rounded-lg border tm-divider bg-[var(--tm-surface-solid)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
              />
              <button
                type="submit"
                data-testid="dropdown-new-folder-submit"
                className="px-2.5 py-1 rounded-lg tm-pill-active text-[11px] font-medium hover:opacity-90"
              >
                创建
              </button>
            </form>
          )}

          <div className="max-h-72 overflow-y-auto space-y-1.5">
            {folders.map((folder) => {
              const childPages = pagesByFolder[folder.id] ?? [];
              const expanded = folder.isExpanded ?? true;
              return (
                <div key={folder.id} className="space-y-0.5">
                  <button
                    type="button"
                    data-testid={`dropdown-folder-toggle-${folder.id}`}
                    onClick={() => toggleFolderExpanded(folder.id)}
                    className="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {expanded ? (
                        <ChevronDown className="w-3 h-3 tm-subtle shrink-0" />
                      ) : (
                        <ChevronRight className="w-3 h-3 tm-subtle shrink-0" />
                      )}
                      {expanded ? (
                        <FolderOpen className="w-3.5 h-3.5 text-[var(--tm-studio)] shrink-0" />
                      ) : (
                        <Folder className="w-3.5 h-3.5 text-[var(--tm-studio)] shrink-0" />
                      )}
                      <span className="truncate">{folder.name}</span>
                    </span>
                    <span className="text-[10px] font-normal tabular-nums tm-subtle">
                      {childPages.length}
                    </span>
                  </button>

                  {expanded && (
                    <div className="pl-4 space-y-0.5">
                      {childPages.length > 0 ? (
                        childPages.map(renderPageRow)
                      ) : (
                        <div className="px-2 py-1 text-[10px] tm-subtle">
                          空文件夹
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {folders.length > 0 && rootPages.length > 0 && (
              <div className="px-2 pt-1 text-[10px] font-medium tm-subtle">
                根目录
              </div>
            )}

            <div className="space-y-0.5">{rootPages.map(renderPageRow)}</div>
          </div>

          <div className="mt-2 pt-2 border-t tm-divider grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="page-create-menu"
              onClick={() => {
                void createPage({ folderId: null });
                setIsOpen(false);
              }}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-xs font-medium transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新建画板</span>
            </button>
            <button
              type="button"
              data-testid="launch-v11-demo-button"
              title="加载示例画板"
              onClick={() => {
                setIsOpen(false);
                void launchInteractiveDemoPage();
              }}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-xs font-medium transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--tm-studio)]" />
              <span>示例画板</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
