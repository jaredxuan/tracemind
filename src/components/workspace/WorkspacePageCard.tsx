import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FolderInput,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  resolvePageDimensions,
  type FolderDocument,
  type PageDocument,
} from '../../core/canvas/index.ts';
import { PAPER_LABELS, formatShortTime } from './workspaceShared.ts';

export interface WorkspacePageCardProps {
  readonly page: PageDocument;
  readonly isActive: boolean;
  readonly strokeCount: number;
  readonly hasAiSession: boolean;
  readonly thumbUrl: string;
  readonly folders: readonly FolderDocument[];
  readonly canDelete: boolean;
  readonly isConfirmDelete: boolean;
  readonly onOpenPage: (pageId: string) => void;
  readonly onRenamePage: (pageId: string, title: string) => Promise<void>;
  readonly onMoveToFolder: (page: PageDocument, folderId: string) => Promise<void>;
  readonly onDuplicatePage: (page: PageDocument) => void;
  readonly onExportPage: (pageId: string) => void;
  readonly onRequestDelete: (pageId: string) => void;
  readonly onConfirmDelete: (pageId: string) => void;
  readonly onCancelDelete: () => void;
}

export function WorkspacePageCard({
  page,
  isActive,
  strokeCount,
  hasAiSession,
  thumbUrl,
  folders,
  canDelete,
  isConfirmDelete,
  onOpenPage,
  onRenamePage,
  onMoveToFolder,
  onDuplicatePage,
  onExportPage,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: WorkspacePageCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editingTitle, setEditingTitle] = useState(page.title);
  const skipBlurCommitRef = useRef(false);

  const dims = resolvePageDimensions(page);

  const handleCommitRename = async () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    const trimmed = editingTitle.trim();
    setIsEditing(false);
    if (trimmed) {
      await onRenamePage(page.id, trimmed);
    }
  };

  return (
    <div
      data-testid={`manager-page-card-${page.id}`}
      className={`group rounded-2xl border flex flex-col overflow-hidden transition-colors ${
        isActive
          ? 'border-[var(--tm-accent)] ring-1 ring-[var(--tm-accent)]'
          : 'tm-divider hover:border-[var(--tm-border-strong)]'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpenPage(page.id)}
        title="点击打开此页面"
        className="relative h-28 w-full bg-[var(--tm-desk)] overflow-hidden text-left"
      >
        {thumbUrl ? (
          <img src={thumbUrl} alt={page.title} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[11px] tm-subtle">
            空白页
          </div>
        )}

        <div className="absolute top-2 left-2 flex items-center gap-1">
          {isActive && (
            <span className="px-2 py-0.5 rounded-full tm-pill-active text-[10px] font-medium">
              当前
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded-full bg-black/50 text-white text-[10px] backdrop-blur-xs">
            {PAPER_LABELS[page.background]} · {dims.pageWidth}×{dims.pageHeight}
          </span>
        </div>

        {hasAiSession && (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/50 text-white text-[10px] backdrop-blur-xs">
            <Sparkles className="w-2.5 h-2.5" />
            <span>AI</span>
          </span>
        )}
      </button>

      <div className="p-3 flex flex-col gap-2">
        {isEditing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCommitRename();
            }}
            className="flex items-center gap-1"
          >
            <input
              autoFocus
              type="text"
              value={editingTitle}
              onChange={(e) => setEditingTitle(e.target.value)}
              onBlur={() => void handleCommitRename()}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  skipBlurCommitRef.current = true;
                  setIsEditing(false);
                }
              }}
              className="flex-1 px-2 py-1 rounded-lg border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
            />
            <button
              type="submit"
              aria-label="确认名称"
              className="p-1 text-[var(--tm-studio)] rounded-lg"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <div className="min-w-0">
            <div className="text-xs font-medium truncate">{page.title}</div>
            <div className="text-[10px] tm-subtle mt-0.5 tabular-nums">
              {strokeCount} 笔 · {formatShortTime(page.updatedAt)}
            </div>
          </div>
        )}

        {/* Move to folder selector */}
        <div className="flex items-center gap-1.5">
          <FolderInput className="w-3 h-3 tm-subtle shrink-0" />
          <select
            aria-label={`移动 ${page.title} 至文件夹`}
            data-testid={`move-page-folder-${page.id}`}
            value={page.folderId ?? ''}
            onChange={(e) => void onMoveToFolder(page, e.target.value)}
            className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--tm-surface-subtle)] text-[11px] outline-none"
          >
            <option value="">根目录</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between pt-1.5 border-t tm-divider text-[11px]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              title="重命名"
              aria-label={`重命名 ${page.title}`}
              onClick={() => {
                skipBlurCommitRef.current = false;
                setIsEditing(true);
                setEditingTitle(page.title);
              }}
              className="p-1.5 rounded-lg tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="复制为新文件"
              data-testid={`duplicate-page-${page.id}`}
              aria-label={`复制 ${page.title}`}
              onClick={() => onDuplicatePage(page)}
              className="p-1.5 rounded-lg tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="导出此页"
              aria-label={`导出 ${page.title}`}
              onClick={() => onExportPage(page.id)}
              className="p-1.5 rounded-lg tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>

          {isConfirmDelete ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid={`confirm-delete-${page.id}`}
                onClick={() => onConfirmDelete(page.id)}
                className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-medium hover:bg-rose-500"
              >
                确认删
              </button>
              <button
                type="button"
                onClick={onCancelDelete}
                className="px-1.5 py-0.5 rounded-md text-[10px] tm-muted hover:bg-[var(--tm-surface-subtle)]"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!canDelete}
              title={canDelete ? '删除此页' : '至少保留一个画板页'}
              aria-label={`删除 ${page.title}`}
              onClick={() => onRequestDelete(page.id)}
              className="p-1.5 rounded-lg tm-subtle hover:bg-rose-500/10 hover:text-rose-600 disabled:opacity-30 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
