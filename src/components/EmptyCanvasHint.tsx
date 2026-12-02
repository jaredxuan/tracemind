import { useRef, type ChangeEvent } from 'react';
import { ImagePlus, Sparkles } from 'lucide-react';
import { isSupportedImageFile, normalizeImportedImageFile } from '../core/canvas/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

/**
 * Quiet starter overlay shown only on a completely blank page with no active AI trace.
 * Vanishes the moment a user draws a stroke, pastes/imports a screenshot, or opens AI guidance.
 */
export function EmptyCanvasHint() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const strokesCount = useCanvasStore((s) => s.strokes.length);
  const isLoadingPage = useCanvasStore((s) => s.isLoadingPage);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const importPageImage = useCanvasStore((s) => s.importPageImage);
  const launchInteractiveDemoPage = useCanvasStore((s) => s.launchInteractiveDemoPage);

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const scanStatus = useAiTraceStore((s) => s.scanStatus);

  const activePage = pages.find((p) => p.id === activePageId);
  const hasImages = (activePage?.referenceImages?.length ?? 0) > 0;
  const hasSession = Boolean(sessionsByPage[activePageId]);

  if (isLoadingPage || strokesCount > 0 || hasImages || hasSession || scanStatus === 'scanning') {
    return null;
  }

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isSupportedImageFile(file)) return;
    const normalized = await normalizeImportedImageFile(file);
    await importPageImage(normalized);
  };

  return (
    <div
      data-testid="empty-canvas-hint"
      className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center px-6 pb-20"
    >
      <div className="flex flex-col items-center text-center max-w-xs select-none opacity-80 hover:opacity-100 transition-opacity duration-300">
        <p className="text-xs font-medium tracking-wide tm-subtle">
          自由落笔或导入截图开始
        </p>

        <div className="pointer-events-auto mt-3 flex items-center gap-2">
          <button
            type="button"
            data-testid="empty-hint-import"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full tm-glass text-xs font-medium tm-muted hover:text-[var(--tm-ink)] transition-colors"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>导入截图</span>
          </button>

          <button
            type="button"
            data-testid="empty-hint-demo"
            onClick={() => void launchInteractiveDemoPage()}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full tm-glass text-xs font-medium tm-muted hover:text-[var(--tm-ink)] transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>示例画板</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />
      </div>
    </div>
  );
}
