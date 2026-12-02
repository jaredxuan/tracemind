import { useRef, useState } from 'react';
import {
  ImagePlus,
  Maximize2,
  Move,
  Trash2,
  X,
} from 'lucide-react';
import {
  isSupportedImageFile,
  normalizeImportedImageFile,
} from '../core/canvas/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

/**
 * Compact floating screenshot/reference image control pill shown in the bottom-right corner
 * whenever the active canvas page contains imported images.
 */
export function PageImagePill() {
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const selectedImageId = useCanvasStore((s) => s.selectedImageId);
  const isImageEditMode = useCanvasStore((s) => s.isImageEditMode);

  const setSelectedImageId = useCanvasStore((s) => s.setSelectedImageId);
  const setImageEditMode = useCanvasStore((s) => s.setImageEditMode);
  const importPageImage = useCanvasStore((s) => s.importPageImage);
  const updatePageImage = useCanvasStore((s) => s.updatePageImage);
  const fitPageImage = useCanvasStore((s) => s.fitPageImage);
  const removePageImage = useCanvasStore((s) => s.removePageImage);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const activePage = pages.find((p) => p.id === activePageId);
  const images = activePage?.referenceImages ?? [];

  if (images.length === 0) {
    return null;
  }

  const activeIndex = selectedImageId
    ? Math.max(
        0,
        images.findIndex((img) => img.id === selectedImageId),
      )
    : images.length - 1;
  const activeImage = images[activeIndex] ?? images[0]!;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !isSupportedImageFile(file)) {
      return;
    }
    try {
      setImportError(null);
      const normalized = await normalizeImportedImageFile(file);
      importPageImage(normalized);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : '图片导入失败');
    }
  };

  return (
    <div
      data-testid="page-image-pill"
      className="fixed bottom-32 right-3.5 lg:bottom-3.5 lg:right-3.5 z-20 flex flex-col items-end gap-2"
    >
      {importError && (
        <div className="px-2.5 py-1 rounded-xl border border-rose-200 bg-rose-50/95 text-rose-700 text-[11px] shadow-md dark:border-rose-900/60 dark:bg-rose-950/90 dark:text-rose-200">
          {importError}
        </div>
      )}

      {expanded ? (
        <div className="flex flex-col gap-2.5 w-60 rounded-2xl tm-glass p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-medium min-w-0">
              <ImagePlus className="w-3.5 h-3.5 tm-muted shrink-0" />
              <span className="truncate">
                截图 ({activeIndex + 1}/{images.length})
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {images.length > 1 && (
                <select
                  aria-label="切换参考图"
                  data-testid="image-layer-select"
                  value={activeImage.id}
                  onChange={(e) => setSelectedImageId(e.target.value)}
                  className="px-1.5 py-0.5 rounded-lg bg-[var(--tm-surface-subtle)] text-[10px] outline-none"
                >
                  {images.map((img, idx) => (
                    <option key={img.id} value={img.id}>
                      图 #{idx + 1}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                aria-label="收起截图面板"
                onClick={() => setExpanded(false)}
                className="p-1 rounded-lg tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="tm-muted">透明度</span>
              <span className="font-mono tabular-nums font-medium">
                {Math.round(activeImage.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="底图不透明度"
              data-testid="image-opacity-slider"
              min={0.15}
              max={1}
              step={0.05}
              value={activeImage.opacity}
              onChange={(e) =>
                updatePageImage(activeImage.id, { opacity: Number(e.target.value) })
              }
              className="tracemind-slider w-full bg-[var(--tm-border-strong)] text-[var(--tm-ink)]"
            />
          </div>

          <div className="grid grid-cols-4 gap-1">
            <button
              type="button"
              data-testid="image-edit-toggle"
              aria-pressed={isImageEditMode}
              title="拖拽调整底图位置与大小"
              onClick={() => setImageEditMode(!isImageEditMode)}
              className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-medium transition-colors ${
                isImageEditMode
                  ? 'tm-pill-active'
                  : 'bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)]'
              }`}
            >
              <Move className="w-3 h-3" />
              <span>位置</span>
            </button>

            <button
              type="button"
              data-testid="image-fit-button"
              title="居中适应纸张"
              onClick={() => fitPageImage(activeImage.id, 0.86)}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-[10px] font-medium transition-colors"
            >
              <Maximize2 className="w-3 h-3" />
              <span>适应</span>
            </button>

            <button
              type="button"
              data-testid="image-add-more-button"
              title="继续添加图片/截图"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-[10px] font-medium transition-colors"
            >
              <ImagePlus className="w-3 h-3" />
              <span>新增</span>
            </button>

            <button
              type="button"
              data-testid="image-remove-button"
              title="移除当前截图"
              onClick={() => removePageImage(activeImage.id)}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[var(--tm-surface-subtle)] text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 text-[10px] font-medium transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              <span>移除</span>
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          data-testid="image-pill-expand"
          onClick={() => setExpanded(true)}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full tm-glass text-xs font-medium hover:opacity-90 transition-opacity"
        >
          <ImagePlus className="w-3.5 h-3.5 tm-muted" />
          <span>截图 ({images.length})</span>
        </button>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />
    </div>
  );
}
