import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileJson,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  PAGE_PAPER_PRESETS,
  loadDecodedImagesForPage,
  resolvePageDimensions,
  type FolderDocument,
  type PageDocument,
  type PagePaperPreset,
  type PaperBackground,
  type Stroke,
} from '../../core/canvas/index.ts';
import {
  parseWorkspaceBackupBundle,
  renderPageThumbnailDataUrl,
} from '../../core/export/index.ts';
import { useAiTraceStore } from '../../store/useAiTraceStore.ts';
import { useCanvasStore } from '../../store/useCanvasStore.ts';
import { WorkspacePageCard } from './WorkspacePageCard.tsx';
import { PAPER_LABELS, type ManagerStatusBanner } from './workspaceShared.ts';

export interface WorkspaceFilesTabProps {
  readonly allStrokesByPage: Record<string, Stroke[]>;
  readonly initialNewFileBg: PaperBackground;
  readonly initialNewFileFolderId: string;
  readonly onUpdateAllStrokes: (next: Record<string, Stroke[]>) => void;
  readonly onExportAllWorkspaceJson: () => Promise<void>;
  readonly onSelectPageForExport: (pageId: string) => void;
  readonly onStatusBanner: (banner: ManagerStatusBanner | null) => void;
  readonly onCloseModal: () => void;
}

export function WorkspaceFilesTab({
  allStrokesByPage,
  initialNewFileBg,
  initialNewFileFolderId,
  onUpdateAllStrokes,
  onExportAllWorkspaceJson,
  onSelectPageForExport,
  onStatusBanner,
  onCloseModal,
}: WorkspaceFilesTabProps) {
  const theme = useCanvasStore((s) => s.theme);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const pages = useCanvasStore((s) => s.pages);
  const folders = useCanvasStore((s) => s.folders);
  const createFolder = useCanvasStore((s) => s.createFolder);
  const renameFolder = useCanvasStore((s) => s.renameFolder);
  const deleteFolder = useCanvasStore((s) => s.deleteFolder);
  const toggleFolderExpanded = useCanvasStore((s) => s.toggleFolderExpanded);
  const movePageToFolder = useCanvasStore((s) => s.movePageToFolder);
  const createPage = useCanvasStore((s) => s.createPage);
  const duplicatePage = useCanvasStore((s) => s.duplicatePage);
  const switchPage = useCanvasStore((s) => s.switchPage);
  const renamePage = useCanvasStore((s) => s.renamePage);
  const deletePage = useCanvasStore((s) => s.deletePage);
  const importWorkspacePages = useCanvasStore((s) => s.importWorkspacePages);
  const loadAllPagesStrokesForPreview = useCanvasStore(
    (s) => s.loadAllPagesStrokesForPreview,
  );

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);

  const [searchQuery, setSearchQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState<'all' | 'root' | string>('all');
  const [newFileTitle, setNewFileTitle] = useState('');
  const [newFileBg, setNewFileBg] = useState<PaperBackground>(initialNewFileBg);
  const [newFilePreset, setNewFilePreset] = useState<PagePaperPreset>('board-16x9');
  const [newFileFolderId, setNewFileFolderId] = useState<string>(initialNewFileFolderId);
  const [newFolderName, setNewFolderName] = useState('');

  const [confirmDeletePageId, setConfirmDeletePageId] = useState<string | null>(null);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState('');
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);
  const [thumbDecodeTick, setThumbDecodeTick] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const skipBlurCommitRef = useRef(false);

  // Warm decoded cache for pages containing screenshots so non-active cards render actual thumbnails
  useEffect(() => {
    const allRefs = pages.flatMap((page) => page.referenceImages ?? []);
    if (allRefs.length === 0) return;
    let cancelled = false;
    void loadDecodedImagesForPage(allRefs).then((decoded) => {
      if (!cancelled && decoded.length > 0) {
        setThumbDecodeTick((tick) => tick + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pages]);

  const activeFilter: 'all' | 'root' | string =
    folderFilter !== 'all' &&
    folderFilter !== 'root' &&
    !folders.some((f) => f.id === folderFilter)
      ? 'all'
      : folderFilter;

  const filteredPages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pages.filter((p) => {
      if (q && !p.title.toLowerCase().includes(q)) {
        return false;
      }
      if (activeFilter === 'root') {
        return !p.folderId || !folders.some((f) => f.id === p.folderId);
      }
      if (activeFilter !== 'all') {
        return p.folderId === activeFilter;
      }
      return true;
    });
  }, [activeFilter, folders, pages, searchQuery]);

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
    void thumbDecodeTick;
    const map: Record<string, string> = {};
    for (const page of pages) {
      const pageStrokes = allStrokesByPage[page.id] ?? [];
      const dims = resolvePageDimensions(page);
      map[page.id] = renderPageThumbnailDataUrl({
        sourceWidth: dims.pageWidth,
        sourceHeight: dims.pageHeight,
        strokes: pageStrokes,
        ...(page.referenceImages && page.referenceImages.length > 0
          ? { referenceImages: page.referenceImages }
          : {}),
        background: page.background,
        theme,
      });
    }
    return map;
  }, [allStrokesByPage, pages, theme, thumbDecodeTick]);

  const handleCreateCustomFile = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = newFileTitle.trim() || `第 ${pages.length + 1} 页`;
    const resolvedFolderId = newFileFolderId || null;
    await createPage({
      title: cleanTitle,
      background: newFileBg,
      folderId: resolvedFolderId,
      paperPreset: newFilePreset,
    });
    setNewFileTitle('');
    const folderLabel = resolvedFolderId
      ? folders.find((f) => f.id === resolvedFolderId)?.name ?? '文件夹'
      : '根目录';
    onStatusBanner({
      kind: 'success',
      text: `已在「${folderLabel}」新建并打开「${cleanTitle}」`,
    });
  };

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newFolderName.trim() || `新建文件夹 ${folders.length + 1}`;
    const created = await createFolder(cleanName);
    setNewFolderName('');
    if (created) {
      setNewFileFolderId(created.id);
      onStatusBanner({
        kind: 'success',
        text: `已创建文件夹「${created.name}」`,
      });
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
    onStatusBanner({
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
    onStatusBanner({
      kind: 'success',
      text: `已将「${page.title}」移动至 ${destName}`,
    });
  };

  const handleImportJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const bundle = parseWorkspaceBackupBundle(text, pages.length, folders.length);
      const count = await importWorkspacePages(bundle.pages, bundle.folders);
      const grouped = await loadAllPagesStrokesForPreview();
      onUpdateAllStrokes(grouped);
      onStatusBanner({
        kind: 'success',
        text:
          bundle.folders.length > 0
            ? `成功导入 ${bundle.folders.length} 个文件夹与 ${count} 个画板文件。`
            : `成功导入 ${count} 个画板文件，已自动打开第一页。`,
      });
    } catch (error) {
      onStatusBanner({
        kind: 'error',
        text: error instanceof Error ? error.message : '导入备份失败',
      });
    }
  };

  const renderCard = (page: PageDocument) => (
    <WorkspacePageCard
      key={page.id}
      page={page}
      isActive={page.id === activePageId}
      strokeCount={allStrokesByPage[page.id]?.length ?? 0}
      hasAiSession={Boolean(sessionsByPage[page.id])}
      thumbUrl={thumbnailsByPage[page.id] ?? ''}
      folders={folders}
      canDelete={pages.length > 1}
      isConfirmDelete={confirmDeletePageId === page.id}
      onOpenPage={(id) => {
        void switchPage(id);
        onCloseModal();
      }}
      onRenamePage={async (id, title) => {
        await renamePage(id, title);
      }}
      onMoveToFolder={handleMovePageToFolder}
      onDuplicatePage={(p) => {
        void duplicatePage(p.id);
        onStatusBanner({
          kind: 'success',
          text: `已创建「${p.title}」的副本并打开`,
        });
      }}
      onExportPage={onSelectPageForExport}
      onRequestDelete={(id) => setConfirmDeletePageId(id)}
      onConfirmDelete={(id) => {
        setConfirmDeletePageId(null);
        void deletePage(id);
      }}
      onCancelDelete={() => setConfirmDeletePageId(null)}
    />
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col p-5 gap-4 overflow-hidden">
      {/* Top Toolbar: New File + New Folder + Backup Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 shrink-0">
        <form
          onSubmit={(e) => void handleCreateCustomFile(e)}
          className="lg:col-span-6 flex flex-wrap sm:flex-nowrap items-center gap-1.5"
        >
          <input
            type="text"
            data-testid="new-file-title-input"
            value={newFileTitle}
            onChange={(e) => setNewFileTitle(e.target.value)}
            placeholder="新建笔记标题…"
            className="flex-1 min-w-36 px-3 py-1.5 rounded-xl border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
          />
          <select
            aria-label="新建文件纸张类型"
            data-testid="new-file-bg-select"
            value={newFileBg}
            onChange={(e) => setNewFileBg(e.target.value as PaperBackground)}
            className="px-2 py-1.5 rounded-xl border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
          >
            {(['dots', 'grid', 'ruled', 'blank'] as PaperBackground[]).map((bg) => (
              <option key={bg} value={bg}>
                {PAPER_LABELS[bg]}纸
              </option>
            ))}
          </select>
          <select
            aria-label="新建文件纸张规格"
            data-testid="new-file-paper-select"
            value={newFilePreset}
            onChange={(e) => setNewFilePreset(e.target.value as PagePaperPreset)}
            className="px-2 py-1.5 rounded-xl border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
          >
            {(Object.keys(PAGE_PAPER_PRESETS) as PagePaperPreset[]).map((presetId) => (
              <option key={presetId} value={presetId}>
                {PAGE_PAPER_PRESETS[presetId].label}
              </option>
            ))}
          </select>
          <select
            aria-label="选择目标文件夹"
            data-testid="new-file-folder-select"
            value={newFileFolderId}
            onChange={(e) => setNewFileFolderId(e.target.value)}
            className="max-w-32 px-2 py-1.5 rounded-xl border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
          >
            <option value="">根目录</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            data-testid="new-file-create-submit"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full tm-pill-active text-xs font-medium hover:opacity-90 transition-opacity"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>新建页</span>
          </button>
        </form>

        {/* Create Folder Form */}
        <form
          onSubmit={(e) => void handleCreateFolder(e)}
          className="lg:col-span-4 flex items-center gap-1.5"
        >
          <input
            type="text"
            data-testid="new-folder-name-input"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="新建文件夹…"
            className="flex-1 min-w-28 px-2.5 py-1.5 rounded-xl border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
          />
          <button
            type="submit"
            data-testid="new-folder-create-submit"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-xs font-medium transition-colors shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[var(--tm-studio)]" />
            <span>建文件夹</span>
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
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-xs font-medium tm-muted hover:text-[var(--tm-ink)] transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>导入</span>
          </button>
          <button
            type="button"
            data-testid="export-all-backup-button"
            title="导出全部文件夹与页面备份"
            onClick={() => void onExportAllWorkspaceJson()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-xs font-medium tm-muted hover:text-[var(--tm-ink)] transition-colors"
          >
            <FileJson className="w-3.5 h-3.5 text-[var(--tm-studio)]" />
            <span>备份</span>
          </button>
        </div>
      </div>

      {/* Folder Filter Pills & Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b tm-divider shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="filter-folder-all"
            onClick={() => setFolderFilter('all')}
            className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
              activeFilter === 'all'
                ? 'tm-pill-active'
                : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
            }`}
          >
            全部 ({pages.length})
          </button>
          {folders.map((folder) => (
            <button
              key={folder.id}
              type="button"
              data-testid={`filter-folder-${folder.id}`}
              onClick={() => setFolderFilter(folder.id)}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                activeFilter === folder.id
                  ? 'tm-pill-active'
                  : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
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
            className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
              activeFilter === 'root'
                ? 'tm-pill-active'
                : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
            }`}
          >
            根目录
          </button>
        </div>

        <div className="relative w-full sm:w-52">
          <Search className="w-3.5 h-3.5 tm-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            data-testid="manager-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索笔记…"
            className="w-full pl-8 pr-3 py-1.5 rounded-full border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
          />
        </div>
      </div>

      {/* Borderless Folder & Page Sections */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-5 pr-0.5">
        {(activeFilter === 'all'
          ? folders
          : activeFilter === 'root'
            ? []
            : folders.filter((f) => f.id === activeFilter)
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
              className="space-y-3 pb-4 border-b tm-divider"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    data-testid={`folder-toggle-${folder.id}`}
                    aria-expanded={expanded}
                    onClick={() => toggleFolderExpanded(folder.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium hover:opacity-80 transition-opacity"
                  >
                    {expanded ? (
                      <ChevronDown className="w-4 h-4 tm-subtle" />
                    ) : (
                      <ChevronRight className="w-4 h-4 tm-subtle" />
                    )}
                    {expanded ? (
                      <FolderOpen className="w-4 h-4 text-[var(--tm-studio)]" />
                    ) : (
                      <Folder className="w-4 h-4 text-[var(--tm-studio)]" />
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
                        className="px-2 py-0.5 rounded-lg border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
                      />
                      <button
                        type="submit"
                        aria-label="确认重命名文件夹"
                        className="p-1 text-[var(--tm-studio)]"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <span
                        onClick={() => toggleFolderExpanded(folder.id)}
                        className="text-xs font-medium cursor-pointer truncate"
                      >
                        {folder.name}
                      </span>
                      <span className="text-[11px] tm-subtle tabular-nums">
                        {childPages.length}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid={`folder-add-page-${folder.id}`}
                    title={`在「${folder.name}」下直接新建一页`}
                    onClick={() => {
                      void createPage({
                        folderId: folder.id,
                        paperPreset: newFilePreset,
                      });
                      onStatusBanner({
                        kind: 'success',
                        text: `已在「${folder.name}」新建页面`,
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[var(--tm-studio)] hover:bg-[var(--tm-surface-subtle)] transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>新建</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`folder-rename-${folder.id}`}
                    title="重命名文件夹"
                    onClick={() => {
                      skipBlurCommitRef.current = false;
                      setEditingFolderId(folder.id);
                      setEditingFolderName(folder.name);
                    }}
                    className="p-1.5 rounded-lg tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>

                  {isConfirmingFolderDelete ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid={`confirm-delete-folder-${folder.id}`}
                        onClick={() => void handleConfirmDeleteFolder(folder)}
                        className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-medium"
                      >
                        确认删
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteFolderId(null)}
                        className="px-1.5 py-0.5 rounded-md text-[10px] tm-muted"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid={`folder-delete-${folder.id}`}
                      title="删除文件夹（内部笔记安全移回根目录）"
                      onClick={() => setConfirmDeleteFolderId(folder.id)}
                      className="p-1.5 rounded-lg tm-subtle hover:bg-rose-500/10 hover:text-rose-600 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {expanded && (
                <div>
                  {childPages.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {childPages.map(renderCard)}
                    </div>
                  ) : (
                    <div className="py-4 text-center text-[11px] tm-subtle">
                      {searchQuery.trim()
                        ? '无匹配页面'
                        : '文件夹为空'}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}

        {/* Uncategorized / Root Pages Section */}
        {(activeFilter === 'all' || activeFilter === 'root') && (
          <section data-testid="root-uncategorized-section" className="space-y-3">
            {folders.length > 0 && (
              <div className="flex items-center gap-1.5 px-1 text-xs font-medium tm-muted">
                <span>根目录</span>
                <span className="text-[11px] tm-subtle tabular-nums">
                  {uncategorizedPages.length}
                </span>
              </div>
            )}

            {uncategorizedPages.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {uncategorizedPages.map(renderCard)}
              </div>
            ) : (
              <div className="py-6 text-center text-xs tm-subtle">
                {searchQuery.trim()
                  ? `没有匹配「${searchQuery}」的笔记`
                  : '根目录暂无页面'}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
