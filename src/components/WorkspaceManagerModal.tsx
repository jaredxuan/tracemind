import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FilePlus2,
  Folder,
  FolderInput,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Pencil,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ANALYSIS_MODE_META } from '../core/ai/index.ts';
import type { FolderDocument, PageDocument, PaperBackground, Stroke } from '../core/canvas/index.ts';
import {
  copyPngBlobToClipboard,
  exportPageToPngBlob,
  exportPageToSvgString,
  parseWorkspaceBackupBundle,
  renderPageThumbnailDataUrl,
  sanitizeExportFileName,
  serializeWorkspaceBackup,
  triggerBlobDownload,
  type AiOverlayExportData,
  type ExportFormat,
} from '../core/export/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

const PAPER_LABELS: Record<PaperBackground, string> = {
  blank: '空白',
  dots: '点阵',
  grid: '方格',
  ruled: '横线',
};

function formatShortTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export function WorkspaceManagerModal() {
  const isOpen = useCanvasStore((s) => s.isWorkspaceManagerOpen);
  const activeTab = useCanvasStore((s) => s.workspaceManagerTab);
  const openWorkspaceManager = useCanvasStore((s) => s.openWorkspaceManager);
  const closeWorkspaceManager = useCanvasStore((s) => s.closeWorkspaceManager);

  const folders = useCanvasStore((s) => s.folders);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const strokes = useCanvasStore((s) => s.strokes);
  const theme = useCanvasStore((s) => s.theme);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const defaultNewPageBackground = useCanvasStore((s) => s.defaultNewPageBackground);

  const createFolder = useCanvasStore((s) => s.createFolder);
  const renameFolder = useCanvasStore((s) => s.renameFolder);
  const toggleFolderExpanded = useCanvasStore((s) => s.toggleFolderExpanded);
  const deleteFolder = useCanvasStore((s) => s.deleteFolder);
  const movePageToFolder = useCanvasStore((s) => s.movePageToFolder);

  const createPage = useCanvasStore((s) => s.createPage);
  const duplicatePage = useCanvasStore((s) => s.duplicatePage);
  const switchPage = useCanvasStore((s) => s.switchPage);
  const renamePage = useCanvasStore((s) => s.renamePage);
  const deletePage = useCanvasStore((s) => s.deletePage);
  const importWorkspacePages = useCanvasStore((s) => s.importWorkspacePages);
  const loadPageStrokesSnapshot = useCanvasStore((s) => s.loadPageStrokesSnapshot);
  const loadAllPagesStrokesForPreview = useCanvasStore(
    (s) => s.loadAllPagesStrokesForPreview,
  );

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);

  // Files & Folders state
  const [searchQuery, setSearchQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState<'all' | 'root' | string>('all');
  const [newFileTitle, setNewFileTitle] = useState('');
  const [newFileBg, setNewFileBg] = useState<PaperBackground>('dots');
  const [newFileFolderId, setNewFileFolderId] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState('');

  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);

  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState('');
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);

  const [allStrokesByPage, setAllStrokesByPage] = useState<Record<string, Stroke[]>>({});
  const [statusBanner, setStatusBanner] = useState<{
    readonly kind: 'success' | 'error';
    readonly text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const skipBlurCommitRef = useRef(false);

  // Export tab state
  const [exportPageId, setExportPageId] = useState(activePageId);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');
  const [exportScale, setExportScale] = useState<1 | 2 | 3>(2);
  const [includeBackground, setIncludeBackground] = useState(true);
  const [includeAiOverlay, setIncludeAiOverlay] = useState(true);
  const [jsonExportScope, setJsonExportScope] = useState<'page' | 'workspace'>('page');
  const [exportFileName, setExportFileName] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied' | 'unsupported'>('idle');

  const activePage = pages.find((p) => p.id === activePageId);

  useEffect(() => {
    if (!isOpen) return;
    setExportPageId(activePageId);
    setConfirmDeletePageId(null);
    setConfirmDeleteFolderId(null);
    setEditingPageId(null);
    setEditingFolderId(null);
    setStatusBanner(null);
    setCopyFeedback('idle');
    setNewFileFolderId(activePage?.folderId ?? '');

    const fallbackBg: PaperBackground =
      defaultNewPageBackground === 'inherit'
        ? (activePage?.background ?? 'dots')
        : defaultNewPageBackground;
    setNewFileBg(fallbackBg);

    let cancelled = false;
    void loadAllPagesStrokesForPreview()
      .then((grouped) => {
        if (!cancelled) {
          setAllStrokesByPage(grouped);
        }
      })
      .catch(() => {
        if (!cancelled && activePageId) {
          setAllStrokesByPage({ [activePageId]: [...strokes] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    activePage?.background,
    activePage?.folderId,
    activePageId,
    defaultNewPageBackground,
    isOpen,
    loadAllPagesStrokesForPreview,
  ]);

  useEffect(() => {
    if (!isOpen || !activePageId) return;
    setAllStrokesByPage((prev) => ({
      ...prev,
      [activePageId]: [...strokes],
    }));
  }, [activePageId, isOpen, strokes]);

  useEffect(() => {
    const targetPage = pages.find((p) => p.id === exportPageId) ?? activePage;
    if (targetPage) {
      setExportFileName(sanitizeExportFileName(targetPage.title, 'tracemind-note'));
    }
  }, [activePage, exportPageId, pages]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeWorkspaceManager();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeWorkspaceManager, isOpen]);

  // Reset folderFilter to 'all' if selected folder was deleted
  useEffect(() => {
    if (
      folderFilter !== 'all' &&
      folderFilter !== 'root' &&
      !folders.some((f) => f.id === folderFilter)
    ) {
      setFolderFilter('all');
    }
  }, [folderFilter, folders]);

  const filteredPages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pages.filter((p) => {
      if (q && !p.title.toLowerCase().includes(q)) {
        return false;
      }
      if (folderFilter === 'root') {
        return !p.folderId || !folders.some((f) => f.id === p.folderId);
      }
      if (folderFilter !== 'all') {
        return p.folderId === folderFilter;
      }
      return true;
    });
  }, [folderFilter, folders, pages, searchQuery]);

  const { folderGroups, uncategorizedPages } = useMemo(() => {
    const validFolderIds = new Set(folders.map((f) => f.id));
    const map: Record<string, PageDocument[]> = {};
    const rootList: PageDocument[] = [];

    for (const page of filteredPages) {
      if (page.folderId && validFolderIds.has(page.folderId)) {
        const list = map[page.folderId];
        if (list) {
          list.push(page);
        } else {
          map[page.folderId] = [page];
        }
      } else {
        rootList.push(page);
      }
    }

    return { folderGroups: map, uncategorizedPages: rootList };
  }, [filteredPages, folders]);

  const thumbnailsByPage = useMemo(() => {
    if (!isOpen || activeTab !== 'files') return {};
    const map: Record<string, string> = {};
    for (const page of pages) {
      const pageStrokes = allStrokesByPage[page.id] ?? [];
      map[page.id] = renderPageThumbnailDataUrl({
        sourceWidth: viewportSize.width,
        sourceHeight: viewportSize.height,
        strokes: pageStrokes,
        background: page.background,
        theme,
      });
    }
    return map;
  }, [activeTab, allStrokesByPage, isOpen, pages, theme, viewportSize.height, viewportSize.width]);

  const targetExportPage = pages.find((p) => p.id === exportPageId) ?? activePage ?? pages[0];
  const targetExportStrokes = targetExportPage
    ? (allStrokesByPage[targetExportPage.id] ?? [])
    : [];
  const targetSession = targetExportPage ? sessionsByPage[targetExportPage.id] : undefined;

  const targetAiOverlay: AiOverlayExportData | undefined = useMemo(() => {
    if (!includeAiOverlay || !targetSession) return undefined;
    return {
      tracePaths: targetSession.result.tracePaths,
      traceLabels: targetSession.result.traceLabels,
      defaultColor: ANALYSIS_MODE_META[targetSession.result.mode].defaultStrokeColor,
      opacity: traceOpacity / 100,
    };
  }, [includeAiOverlay, targetSession, traceOpacity]);

  const exportPreviewDataUrl = useMemo(() => {
    if (!isOpen || activeTab !== 'export' || !targetExportPage) {
      return '';
    }
    return renderPageThumbnailDataUrl({
      sourceWidth: Math.max(320, viewportSize.width),
      sourceHeight: Math.max(240, viewportSize.height),
      strokes: targetExportStrokes,
      background: targetExportPage.background,
      theme,
      thumbWidth: 440,
      thumbHeight: 270,
    });
  }, [
    activeTab,
    isOpen,
    targetExportPage,
    targetExportStrokes,
    theme,
    viewportSize.height,
    viewportSize.width,
  ]);

  if (!isOpen) {
    return null;
  }

  const handleCreateCustomFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = newFileTitle.trim() || `第 ${pages.length + 1} 页`;
    const resolvedFolderId = newFileFolderId || null;
    await createPage({
      title: cleanTitle,
      background: newFileBg,
      folderId: resolvedFolderId,
    });
    setNewFileTitle('');
    const folderLabel = resolvedFolderId
      ? folders.find((f) => f.id === resolvedFolderId)?.name ?? '文件夹'
      : '根目录';
    setStatusBanner({
      kind: 'success',
      text: `已在「${folderLabel}」新建并打开「${cleanTitle}」`,
    });
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFolderName.trim() || `新建文件夹 ${folders.length + 1}`;
    const created = await createFolder(cleanName);
    setNewFolderName('');
    if (created) {
      setNewFileFolderId(created.id);
      setStatusBanner({
        kind: 'success',
        text: `已创建文件夹「${created.name}」`,
      });
    }
  };

  const handleCommitInlinePageRename = async (pageId: string) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    const trimmed = editingTitle.trim();
    setEditingPageId(null);
    if (trimmed) {
      await renamePage(pageId, trimmed);
    }
  };

  const handleCommitInlineFolderRename = async (folderId: string) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    const trimmed = editingFolderName.trim();
    setEditingFolderId(null);
    if (trimmed) {
      await renameFolder(folderId, trimmed);
    }
  };

  const handleConfirmDeleteFolder = async (folder: FolderDocument) => {
    setConfirmDeleteFolderId(null);
    const movedCount = await deleteFolder(folder.id);
    if (newFileFolderId === folder.id) {
      setNewFileFolderId('');
    }
    setStatusBanner({
      kind: 'success',
      text:
        movedCount > 0
          ? `已删除文件夹「${folder.name}」，内部 ${movedCount} 页笔记已安全移至根目录「未归类」。`
          : `已删除空文件夹「${folder.name}」。`,
    });
  };

  const handleMovePageToFolder = async (page: PageDocument, nextFolderId: string) => {
    const resolvedFolderId = nextFolderId || null;
    await movePageToFolder(page.id, resolvedFolderId);
    const destName = resolvedFolderId
      ? folders.find((f) => f.id === resolvedFolderId)?.name ?? '文件夹'
      : '根目录「未归类」';
    setStatusBanner({
      kind: 'success',
      text: `已将「${page.title}」移动至 ${destName}`,
    });
  };

  const handleImportJson = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const bundle = parseWorkspaceBackupBundle(text, pages.length, folders.length);
      const count = await importWorkspacePages(bundle.pages, bundle.folders);
      const grouped = await loadAllPagesStrokesForPreview();
      setAllStrokesByPage(grouped);
      setStatusBanner({
        kind: 'success',
        text:
          bundle.folders.length > 0
            ? `成功导入 ${bundle.folders.length} 个文件夹与 ${count} 个画板文件。`
            : `成功导入 ${count} 个画板文件，已自动打开第一页。`,
      });
    } catch (error) {
      setStatusBanner({
        kind: 'error',
        text: error instanceof Error ? error.message : '导入备份失败',
      });
    }
  };

  const handleExportAllWorkspaceJson = async () => {
    const stateActiveStrokes = activePageId ? { [activePageId]: [...strokes] } : {};
    let grouped: Record<string, Stroke[]> = stateActiveStrokes;
    try {
      grouped = await loadAllPagesStrokesForPreview();
    } catch {
      grouped = stateActiveStrokes;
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

  const handleDownloadExport = async () => {
    if (!targetExportPage) return;
    setIsExporting(true);
    setStatusBanner(null);

    try {
      const baseName = sanitizeExportFileName(
        exportFileName,
        sanitizeExportFileName(targetExportPage.title, 'tracemind-note'),
      );
      const latestStrokes = await loadPageStrokesSnapshot(targetExportPage.id);

      if (exportFormat === 'png') {
        const blob = await exportPageToPngBlob({
          width: viewportSize.width,
          height: viewportSize.height,
          scale: exportScale,
          strokes: latestStrokes,
          background: targetExportPage.background,
          theme,
          includeBackground,
          ...(targetAiOverlay ? { aiOverlay: targetAiOverlay } : {}),
        });
        triggerBlobDownload(blob, `${baseName}.png`);
        setStatusBanner({
          kind: 'success',
          text: `已导出高清 PNG 图片 (${baseName}.png · ${exportScale}x)`,
        });
      } else if (exportFormat === 'svg') {
        const svgString = exportPageToSvgString({
          width: viewportSize.width,
          height: viewportSize.height,
          strokes: latestStrokes,
          background: targetExportPage.background,
          theme,
          includeBackground,
          title: targetExportPage.title,
          ...(targetAiOverlay ? { aiOverlay: targetAiOverlay } : {}),
        });
        triggerBlobDownload(
          new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }),
          `${baseName}.svg`,
        );
        setStatusBanner({
          kind: 'success',
          text: `已导出矢量 SVG 文件 (${baseName}.svg)`,
        });
      } else {
        if (jsonExportScope === 'workspace') {
          await handleExportAllWorkspaceJson();
        } else {
          const parentFolder = targetExportPage.folderId
            ? folders.find((f) => f.id === targetExportPage.folderId)
            : undefined;
          const json = serializeWorkspaceBackup(
            [{ page: targetExportPage, strokes: latestStrokes }],
            'page',
            parentFolder ? [parentFolder] : undefined,
          );
          triggerBlobDownload(
            new Blob([json], { type: 'application/json;charset=utf-8' }),
            `${baseName}.tracemind.json`,
          );
          setStatusBanner({
            kind: 'success',
            text: `已导出单页备份 (${baseName}.tracemind.json)`,
          });
        }
      }
    } catch (error) {
      setStatusBanner({
        kind: 'error',
        text: error instanceof Error ? error.message : '导出失败，请重试',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyPng = async () => {
    if (!targetExportPage) return;
    setIsExporting(true);
    try {
      const latestStrokes = await loadPageStrokesSnapshot(targetExportPage.id);
      const blob = await exportPageToPngBlob({
        width: viewportSize.width,
        height: viewportSize.height,
        scale: exportScale,
        strokes: latestStrokes,
        background: targetExportPage.background,
        theme,
        includeBackground,
        ...(targetAiOverlay ? { aiOverlay: targetAiOverlay } : {}),
      });
      const ok = await copyPngBlobToClipboard(blob);
      setCopyFeedback(ok ? 'copied' : 'unsupported');
      window.setTimeout(() => setCopyFeedback('idle'), 2200);
    } catch {
      setCopyFeedback('unsupported');
      window.setTimeout(() => setCopyFeedback('idle'), 2200);
    } finally {
      setIsExporting(false);
    }
  };

  const renderPageCard = (page: PageDocument) => {
    const isActive = page.id === activePageId;
    const strokeCount = allStrokesByPage[page.id]?.length ?? 0;
    const hasAiSession = Boolean(sessionsByPage[page.id]);
    const thumbUrl = thumbnailsByPage[page.id] ?? '';
    const isEditing = editingPageId === page.id;
    const isConfirmDelete = confirmDeletePageId === page.id;

    return (
      <div
        key={page.id}
        data-testid={`manager-page-card-${page.id}`}
        className={`group rounded-2xl border flex flex-col overflow-hidden transition-all ${
          isActive
            ? 'border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-50/30 dark:bg-indigo-950/20'
            : 'border-zinc-200/90 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            void switchPage(page.id);
            closeWorkspaceManager();
          }}
          title="点击打开此页面"
          className="relative h-28 w-full bg-stone-100 dark:bg-zinc-950 overflow-hidden text-left"
        >
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={page.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[11px] text-zinc-400">
              空白预览
            </div>
          )}

          <div className="absolute top-2 left-2 flex items-center gap-1">
            {isActive && (
              <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-medium shadow-xs">
                当前编辑
              </span>
            )}
            <span className="px-1.5 py-0.5 rounded-md bg-black/55 text-white text-[10px] backdrop-blur-xs">
              {PAPER_LABELS[page.background]}
            </span>
          </div>

          {hasAiSession && (
            <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-600/90 text-white text-[10px]">
              <Sparkles className="w-2.5 h-2.5" />
              <span>含 AI 标注</span>
            </span>
          )}
        </button>

        <div className="p-3 flex flex-col gap-2">
          {isEditing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCommitInlinePageRename(page.id);
              }}
              className="flex items-center gap-1"
            >
              <input
                autoFocus
                type="text"
                value={editingTitle}
                onChange={(e) => setEditingTitle(e.target.value)}
                onBlur={() => void handleCommitInlinePageRename(page.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    skipBlurCommitRef.current = true;
                    setEditingPageId(null);
                  }
                }}
                className="flex-1 px-2 py-1 rounded-lg border border-indigo-500 bg-white dark:bg-zinc-800 text-xs outline-none"
              />
              <button
                type="submit"
                aria-label="确认名称"
                className="p-1 text-emerald-600 hover:bg-emerald-50 rounded-lg"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{page.title}</div>
              <div className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-0.5 tabular-nums">
                {strokeCount} 笔 · {formatShortTime(page.updatedAt)}
              </div>
            </div>
          )}

          {/* Move to folder selector */}
          <div className="flex items-center gap-1.5">
            <FolderInput className="w-3 h-3 text-zinc-400 shrink-0" />
            <select
              aria-label={`移动 ${page.title} 至文件夹`}
              data-testid={`move-page-folder-${page.id}`}
              value={page.folderId ?? ''}
              onChange={(e) => void handleMovePageToFolder(page, e.target.value)}
              className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-zinc-200 bg-zinc-50 text-[11px] outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-800/80"
            >
              <option value="">根目录（未归类）</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  文件夹：{folder.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between pt-1.5 border-t border-zinc-100 dark:border-zinc-800/80 text-[11px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="重命名"
                aria-label={`重命名 ${page.title}`}
                onClick={() => {
                  skipBlurCommitRef.current = false;
                  setEditingPageId(page.id);
                  setEditingTitle(page.title);
                }}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="复制为新文件"
                data-testid={`duplicate-page-${page.id}`}
                aria-label={`复制 ${page.title}`}
                onClick={() => {
                  void duplicatePage(page.id);
                  setStatusBanner({
                    kind: 'success',
                    text: `已创建「${page.title}」的副本并打开`,
                  });
                }}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="导出此页"
                aria-label={`导出 ${page.title}`}
                onClick={() => {
                  setExportPageId(page.id);
                  openWorkspaceManager('export');
                }}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-indigo-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>

            {isConfirmDelete ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid={`confirm-delete-${page.id}`}
                  onClick={() => {
                    setConfirmDeletePageId(null);
                    void deletePage(page.id);
                  }}
                  className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-medium hover:bg-rose-500"
                >
                  确认删
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeletePageId(null)}
                  className="px-1.5 py-0.5 rounded-md text-[10px] text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                title={pages.length <= 1 ? '至少保留一个页面' : '删除文件'}
                aria-label={`删除 ${page.title}`}
                disabled={pages.length <= 1}
                onClick={() => setConfirmDeletePageId(page.id)}
                className={`p-1.5 rounded-lg transition-colors ${
                  pages.length <= 1
                    ? 'opacity-25 cursor-not-allowed text-zinc-400'
                    : 'text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-5"
    >
      <div className="w-full max-w-5xl rounded-2xl border border-zinc-200/90 bg-white text-zinc-800 shadow-2xl dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-100 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header & Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <FolderKanban className="w-4 h-4" />
            </div>
            <div>
              <h2 id="workspace-manager-title" className="text-sm font-semibold">
                文件管理与导出中心
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                支持文件夹归类整理、页面迁移及 PNG / SVG / JSON 备份导出
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800">
              <button
                type="button"
                data-testid="manager-tab-files"
                onClick={() => openWorkspaceManager('files')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'files'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span>文件管理 ({folders.length} 文件夹 · {pages.length} 页)</span>
              </button>
              <button
                type="button"
                data-testid="manager-tab-export"
                onClick={() => openWorkspaceManager('export')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'export'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>导出中心</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="workspace-manager-close"
              aria-label="关闭窗口"
              onClick={closeWorkspaceManager}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status Toast */}
        {statusBanner && (
          <div
            data-testid="manager-status-banner"
            className={`mx-5 mt-3 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2 shrink-0 ${
              statusBanner.kind === 'success'
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60'
                : 'bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60'
            }`}
          >
            <span>{statusBanner.text}</span>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => setStatusBanner(null)}
              className="opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Tab 1: Files & Folders Management */}
        {activeTab === 'files' ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-5 gap-3.5">
            {/* Creation & Backup Bar */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 p-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-950/40 shrink-0">
              {/* Create Page Form */}
              <form
                onSubmit={(e) => void handleCreateCustomFile(e)}
                className="lg:col-span-6 flex flex-wrap items-center gap-1.5"
              >
                <input
                  type="text"
                  data-testid="new-file-title-input"
                  value={newFileTitle}
                  onChange={(e) => setNewFileTitle(e.target.value)}
                  placeholder="新建笔记名（如：函数极值）"
                  className="flex-1 min-w-36 px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
                <select
                  aria-label="新建文件纸张类型"
                  data-testid="new-file-bg-select"
                  value={newFileBg}
                  onChange={(e) => setNewFileBg(e.target.value as PaperBackground)}
                  className="px-2 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                >
                  {(['dots', 'grid', 'ruled', 'blank'] as PaperBackground[]).map((bg) => (
                    <option key={bg} value={bg}>
                      {PAPER_LABELS[bg]}纸
                    </option>
                  ))}
                </select>
                <select
                  aria-label="选择目标文件夹"
                  data-testid="new-file-folder-select"
                  value={newFileFolderId}
                  onChange={(e) => setNewFileFolderId(e.target.value)}
                  className="max-w-32 px-2 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <option value="">根目录（未归类）</option>
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  data-testid="new-file-create-submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium shadow-xs transition-colors"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>新建页</span>
                </button>
              </form>

              {/* Create Folder Form + Backup Actions */}
              <form
                onSubmit={(e) => void handleCreateFolder(e)}
                className="lg:col-span-4 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  data-testid="new-folder-name-input"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="新建文件夹名称..."
                  className="flex-1 min-w-28 px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
                <button
                  type="submit"
                  data-testid="new-folder-create-submit"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:border-indigo-900/70 dark:bg-indigo-950/40 dark:text-indigo-300 text-xs font-medium transition-colors shrink-0"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>新建文件夹</span>
                </button>
              </form>

              <div className="lg:col-span-2 flex items-center justify-end gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  data-testid="import-backup-input"
                  onChange={(e) => void handleImportJson(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid="import-backup-button"
                  title="导入 .tracemind.json 备份"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>导入</span>
                </button>
                <button
                  type="button"
                  data-testid="export-all-backup-button"
                  title="导出全部文件夹与页面备份"
                  onClick={() => void handleExportAllWorkspaceJson()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 transition-colors"
                >
                  <FileJson className="w-3.5 h-3.5 text-amber-500" />
                  <span>备份</span>
                </button>
              </div>
            </div>

            {/* Folder Filter Pills & Search */}
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="filter-folder-all"
                  onClick={() => setFolderFilter('all')}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-medium transition-colors ${
                    folderFilter === 'all'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                  }`}
                >
                  全部目录 ({pages.length})
                </button>
                {folders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    data-testid={`filter-folder-${folder.id}`}
                    onClick={() => setFolderFilter(folder.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-medium transition-colors ${
                      folderFilter === folder.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    <Folder className="w-3 h-3" />
                    <span>{folder.name}</span>
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="filter-folder-root"
                  onClick={() => setFolderFilter('root')}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-medium transition-colors ${
                    folderFilter === 'root'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                  }`}
                >
                  未归类
                </button>
              </div>

              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  data-testid="manager-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索笔记标题..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-xs outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-950/40"
                />
              </div>
            </div>

            {/* Hierarchical Folder & Page Sections */}
            <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-0.5">
              {/* Folder Sections */}
              {(folderFilter === 'all'
                ? folders
                : folderFilter === 'root'
                  ? []
                  : folders.filter((f) => f.id === folderFilter)
              ).map((folder) => {
                const childPages = folderGroups[folder.id] ?? [];
                const expanded =
                  searchQuery.trim().length > 0 ? true : (folder.isExpanded ?? true);
                const isEditingFolder = editingFolderId === folder.id;
                const isConfirmingFolderDelete = confirmDeleteFolderId === folder.id;

                return (
                  <section
                    key={folder.id}
                    data-testid={`folder-section-${folder.id}`}
                    className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/30 p-3 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          data-testid={`folder-toggle-${folder.id}`}
                          aria-expanded={expanded}
                          onClick={() => toggleFolderExpanded(folder.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:text-indigo-600 dark:hover:text-indigo-400"
                        >
                          {expanded ? (
                            <ChevronDown className="w-4 h-4 text-zinc-400" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-zinc-400" />
                          )}
                          {expanded ? (
                            <FolderOpen className="w-4 h-4 text-indigo-500" />
                          ) : (
                            <Folder className="w-4 h-4 text-indigo-500" />
                          )}
                        </button>

                        {isEditingFolder ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleCommitInlineFolderRename(folder.id);
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              autoFocus
                              type="text"
                              data-testid={`folder-rename-input-${folder.id}`}
                              value={editingFolderName}
                              onChange={(e) => setEditingFolderName(e.target.value)}
                              onBlur={() => void handleCommitInlineFolderRename(folder.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  skipBlurCommitRef.current = true;
                                  setEditingFolderId(null);
                                }
                              }}
                              className="px-2 py-0.5 rounded-lg border border-indigo-500 bg-white dark:bg-zinc-800 text-xs outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="确认重命名文件夹"
                              className="p-1 text-emerald-600"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <span
                              onClick={() => toggleFolderExpanded(folder.id)}
                              className="text-xs font-semibold cursor-pointer truncate"
                            >
                              {folder.name}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-zinc-200/80 dark:bg-zinc-800 text-[10px] font-medium text-zinc-600 dark:text-zinc-300 tabular-nums">
                              {childPages.length} 页
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          data-testid={`folder-add-page-${folder.id}`}
                          onClick={() => {
                            void createPage({
                              title: `${folder.name} · 第 ${childPages.length + 1} 页`,
                              folderId: folder.id,
                            });
                            setStatusBanner({
                              kind: 'success',
                              text: `已在「${folder.name}」内新建空白笔记页`,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40 transition-colors"
                        >
                          <FilePlus2 className="w-3 h-3" />
                          <span>在此新建</span>
                        </button>

                        <button
                          type="button"
                          title="重命名文件夹"
                          data-testid={`folder-rename-${folder.id}`}
                          aria-label={`重命名文件夹 ${folder.name}`}
                          onClick={() => {
                            skipBlurCommitRef.current = false;
                            setEditingFolderId(folder.id);
                            setEditingFolderName(folder.name);
                          }}
                          className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>

                        {isConfirmingFolderDelete ? (
                          <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-lg px-2 py-0.5">
                            <span className="text-[10px] text-rose-700 dark:text-rose-300">
                              {childPages.length > 0
                                ? `删文件夹（${childPages.length} 页将移至未归类）？`
                                : '确认删除？'}
                            </span>
                            <button
                              type="button"
                              data-testid={`confirm-delete-folder-${folder.id}`}
                              onClick={() => void handleConfirmDeleteFolder(folder)}
                              className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-medium hover:bg-rose-500"
                            >
                              确认
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteFolderId(null)}
                              className="px-1 py-0.5 text-[10px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title="删除文件夹（内部笔记保留并移至根目录）"
                            data-testid={`folder-delete-${folder.id}`}
                            aria-label={`删除文件夹 ${folder.name}`}
                            onClick={() => setConfirmDeleteFolderId(folder.id)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {expanded && (
                      childPages.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {childPages.map(renderPageCard)}
                        </div>
                      ) : (
                        <div className="py-4 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-[11px] text-zinc-400">
                          此文件夹暂无笔记，可在卡片下拉框中选择“移动至 {folder.name}”或点击右上角“在此新建”。
                        </div>
                      )
                    )}
                  </section>
                );
              })}

              {/* Root / Uncategorized Section */}
              {(folderFilter === 'all' || folderFilter === 'root') && (
                <section data-testid="root-uncategorized-section" className="space-y-2.5">
                  {folders.length > 0 && (
                    <div className="flex items-center gap-2 px-1">
                      <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        未归类（根目录）
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] font-medium text-zinc-500 tabular-nums">
                        {uncategorizedPages.length} 页
                      </span>
                    </div>
                  )}

                  {uncategorizedPages.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {uncategorizedPages.map(renderPageCard)}
                    </div>
                  ) : (
                    <div className="py-6 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-400">
                      {searchQuery.trim()
                        ? `没有匹配「${searchQuery}」的笔记页`
                        : '根目录暂无未归类页面'}
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
        ) : (
          /* Tab 2: Export Center */
          <div className="flex-1 min-h-0 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Left: Preview */}
            <div className="flex flex-col gap-3">
              <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                导出效果预览
              </div>
              <div
                className="relative flex-1 min-h-60 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 overflow-hidden flex items-center justify-center p-3"
                style={{
                  backgroundImage: !includeBackground
                    ? 'linear-gradient(45deg, rgba(161,161,170,0.16) 25%, transparent 25%), linear-gradient(-45deg, rgba(161,161,170,0.16) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(161,161,170,0.16) 75%), linear-gradient(-45deg, transparent 75%, rgba(161,161,170,0.16) 75%)'
                    : undefined,
                  backgroundSize: !includeBackground ? '16px 16px' : undefined,
                  backgroundPosition: !includeBackground
                    ? '0 0, 0 8px, 8px -8px, -8px 0px'
                    : undefined,
                }}
              >
                {targetExportPage && (
                  <ExportPreviewCanvas
                    width={viewportSize.width}
                    height={viewportSize.height}
                    strokes={targetExportStrokes}
                    background={targetExportPage.background}
                    theme={theme}
                    includeBackground={includeBackground}
                    aiOverlay={targetAiOverlay}
                    fallbackUrl={exportPreviewDataUrl}
                  />
                )}
              </div>

              {targetExportPage && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-100/80 dark:bg-zinc-800/60 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  <span>
                    尺寸：{viewportSize.width} × {viewportSize.height} px
                    {exportFormat === 'png'
                      ? ` (输出 ${viewportSize.width * exportScale}×${viewportSize.height * exportScale})`
                      : ''}
                  </span>
                  <span>
                    包含 {targetExportStrokes.length} 笔
                    {targetAiOverlay
                      ? ` + ${targetAiOverlay.tracePaths.length} 条 AI 线 / ${targetAiOverlay.traceLabels.length} 个标注`
                      : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Right: Export Options */}
            <div className="flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="export-page-select"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                  >
                    选择要导出的文件页
                  </label>
                  <select
                    id="export-page-select"
                    data-testid="export-page-select"
                    value={targetExportPage?.id ?? ''}
                    onChange={(e) => setExportPageId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950/60"
                  >
                    {pages.map((p, idx) => {
                      const folder = p.folderId
                        ? folders.find((f) => f.id === p.folderId)
                        : undefined;
                      return (
                        <option key={p.id} value={p.id}>
                          {idx + 1}. {folder ? `[${folder.name}] ` : ''}
                          {p.title} ({allStrokesByPage[p.id]?.length ?? 0} 笔)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    导出格式
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    <FormatCard
                      testId="export-format-png"
                      selected={exportFormat === 'png'}
                      onClick={() => setExportFormat('png')}
                      icon={<ImageIcon className="w-4 h-4" />}
                      title="PNG 图片"
                      subtitle="高清位图分享"
                    />
                    <FormatCard
                      testId="export-format-svg"
                      selected={exportFormat === 'svg'}
                      onClick={() => setExportFormat('svg')}
                      icon={<FileCode2 className="w-4 h-4" />}
                      title="SVG 矢量"
                      subtitle="无限放大可编辑"
                    />
                    <FormatCard
                      testId="export-format-json"
                      selected={exportFormat === 'json'}
                      onClick={() => setExportFormat('json')}
                      icon={<FileJson className="w-4 h-4" />}
                      title="JSON 备份"
                      subtitle="含文件夹完整恢复"
                    />
                  </div>
                </div>

                {exportFormat === 'png' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-zinc-600 dark:text-zinc-300">
                      图片清晰度倍率
                    </span>
                    <div className="flex items-center gap-1 p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800">
                      {([1, 2, 3] as const).map((scale) => (
                        <button
                          key={scale}
                          type="button"
                          data-testid={`export-scale-${scale}x`}
                          onClick={() => setExportScale(scale)}
                          className={`px-3 py-1 rounded-lg text-xs font-mono font-medium transition-colors ${
                            exportScale === scale
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                          }`}
                        >
                          {scale}x
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {exportFormat === 'json' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-zinc-600 dark:text-zinc-300">备份范围</span>
                    <div className="flex items-center gap-1 p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800">
                      <button
                        type="button"
                        onClick={() => setJsonExportScope('page')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          jsonExportScope === 'page'
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        仅当前选定页
                      </button>
                      <button
                        type="button"
                        onClick={() => setJsonExportScope('workspace')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          jsonExportScope === 'workspace'
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        全部目录（{folders.length} 文件夹 / {pages.length} 页）
                      </button>
                    </div>
                  </div>
                )}

                {exportFormat !== 'json' && (
                  <div className="space-y-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 p-3 bg-zinc-50/70 dark:bg-zinc-950/35">
                    <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
                      <span className="text-zinc-700 dark:text-zinc-300">
                        包含纸张底纹与背景色（关闭即透明背景）
                      </span>
                      <input
                        type="checkbox"
                        data-testid="export-include-bg"
                        checked={includeBackground}
                        onChange={(e) => setIncludeBackground(e.target.checked)}
                        className="w-4 h-4 rounded border-zinc-300 text-indigo-600"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
                      <span
                        className={
                          targetSession
                            ? 'text-zinc-700 dark:text-zinc-300'
                            : 'text-zinc-400 dark:text-zinc-500'
                        }
                      >
                        一并导出未写入的 AI 临摹引导线与文字标注
                      </span>
                      <input
                        type="checkbox"
                        data-testid="export-include-ai"
                        disabled={!targetSession}
                        checked={Boolean(targetSession && includeAiOverlay)}
                        onChange={(e) => setIncludeAiOverlay(e.target.checked)}
                        className="w-4 h-4 rounded border-zinc-300 text-indigo-600 disabled:opacity-40"
                      />
                    </label>
                  </div>
                )}

                {!(exportFormat === 'json' && jsonExportScope === 'workspace') && (
                  <div>
                    <label
                      htmlFor="export-filename-input"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                    >
                      导出文件名
                    </label>
                    <div className="flex items-center rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950/60 overflow-hidden">
                      <input
                        id="export-filename-input"
                        data-testid="export-filename-input"
                        type="text"
                        value={exportFileName}
                        onChange={(e) => setExportFileName(e.target.value)}
                        className="flex-1 px-3 py-2 bg-transparent text-xs outline-none"
                      />
                      <span className="px-3 text-[11px] font-mono text-zinc-400 border-l border-zinc-200 dark:border-zinc-700">
                        {exportFormat === 'json' ? '.tracemind.json' : `.${exportFormat}`}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-200/80 dark:border-zinc-800">
                <button
                  type="button"
                  data-testid="export-download-button"
                  disabled={isExporting || !targetExportPage}
                  onClick={() => void handleDownloadExport()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {isExporting
                      ? '正在生成...'
                      : exportFormat === 'png'
                        ? '下载高清 PNG'
                        : exportFormat === 'svg'
                          ? '下载 SVG 矢量图'
                          : '下载 JSON 备份'}
                  </span>
                </button>

                {exportFormat === 'png' && (
                  <button
                    type="button"
                    data-testid="export-copy-png-button"
                    disabled={isExporting || !targetExportPage}
                    onClick={() => void handleCopyPng()}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl border border-zinc-200 hover:bg-zinc-100 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>
                      {copyFeedback === 'copied'
                        ? '已复制'
                        : copyFeedback === 'unsupported'
                          ? '环境不支持复制'
                          : '复制图片'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FormatCard({
  testId,
  selected,
  onClick,
  icon,
  title,
  subtitle,
}: {
  readonly testId: string;
  readonly selected: boolean;
  readonly onClick: () => void;
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly subtitle: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`p-2.5 rounded-xl border text-left transition-all ${
        selected
          ? 'border-indigo-500 bg-indigo-50/70 text-indigo-700 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/35 dark:text-indigo-300'
          : 'border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
      }`}
    >
      <div className="mb-1.5">{icon}</div>
      <div className="text-xs font-semibold">{title}</div>
      <div className="text-[10px] opacity-75 mt-0.5">{subtitle}</div>
    </button>
  );
}

function ExportPreviewCanvas({
  width,
  height,
  strokes,
  background,
  theme,
  includeBackground,
  aiOverlay,
  fallbackUrl,
}: {
  readonly width: number;
  readonly height: number;
  readonly strokes: readonly Stroke[];
  readonly background: PaperBackground;
  readonly theme: 'light' | 'dark';
  readonly includeBackground: boolean;
  readonly aiOverlay?: AiOverlayExportData | undefined;
  readonly fallbackUrl: string;
}) {
  const [previewSrc, setPreviewSrc] = useState(fallbackUrl);
  const activeBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void exportPageToPngBlob({
      width,
      height,
      scale: 1,
      strokes,
      background,
      theme,
      includeBackground,
      ...(aiOverlay ? { aiOverlay } : {}),
    })
      .then((blob) => {
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        if (activeBlobUrlRef.current) {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        }
        activeBlobUrlRef.current = url;
        setPreviewSrc(url);
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewSrc(fallbackUrl);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [aiOverlay, background, fallbackUrl, height, includeBackground, strokes, theme, width]);

  useEffect(() => {
    return () => {
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
    };
  }, []);

  if (!previewSrc) {
    return <span className="text-xs text-zinc-400">生成预览中...</span>;
  }

  return (
    <img
      src={previewSrc}
      alt="导出预览图"
      className="max-w-full max-h-60 object-contain rounded-lg shadow-sm"
    />
  );
}
