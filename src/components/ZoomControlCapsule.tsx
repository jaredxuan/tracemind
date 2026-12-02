import { Minus, Plus } from 'lucide-react';
import {
  MAX_VIEWPORT_SCALE,
  MIN_VIEWPORT_SCALE,
  computeFitPageViewport,
} from '../core/canvas/index.ts';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export function ZoomControlCapsule() {
  const viewport = useCanvasStore((s) => s.viewport);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const zoomIn = useCanvasStore((s) => s.zoomIn);
  const zoomOut = useCanvasStore((s) => s.zoomOut);
  const resetViewport = useCanvasStore((s) => s.resetViewport);

  const { pageWidth, pageHeight } = resolveActivePageSize(pages, activePageId, viewportSize);
  const fitVp = computeFitPageViewport(
    pageWidth,
    pageHeight,
    viewportSize.width,
    viewportSize.height,
  );

  const zoomPercent = Math.round(viewport.scale * 100);
  const isAtMin = viewport.scale <= MIN_VIEWPORT_SCALE + 1e-4;
  const isAtMax = viewport.scale >= MAX_VIEWPORT_SCALE - 1e-4;
  const isModified =
    Math.abs(viewport.scale - fitVp.scale) > 1e-3 ||
    Math.abs(viewport.offsetX - fitVp.offsetX) > 2 ||
    Math.abs(viewport.offsetY - fitVp.offsetY) > 2;

  return (
    <div
      data-testid="zoom-control-capsule"
      role="group"
      aria-label="画布缩放控制"
      className="fixed bottom-32 left-3.5 lg:bottom-3.5 lg:left-3.5 z-20 flex items-center gap-0.5 p-1 rounded-full tm-glass transition-colors duration-200"
    >
      <button
        type="button"
        data-testid="zoom-out-button"
        title="缩小视图"
        aria-label="缩小画布"
        disabled={isAtMin}
        onClick={zoomOut}
        className="w-7 h-7 rounded-full flex items-center justify-center tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        data-testid="zoom-reset-button"
        title="点击重置至 100% 居中 (Ctrl/Cmd + 0)"
        aria-label={`当前缩放 ${zoomPercent}%，点击重置至 100% 居中`}
        onClick={resetViewport}
        className={`h-7 min-w-12 px-2 rounded-full text-[11px] font-medium tabular-nums transition-colors ${
          isModified
            ? 'bg-[var(--tm-surface-subtle)] text-[var(--tm-ink)] hover:bg-[var(--tm-border)]'
            : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
        }`}
      >
        {zoomPercent}%
      </button>

      <button
        type="button"
        data-testid="zoom-in-button"
        title="放大视图"
        aria-label="放大画布"
        disabled={isAtMax}
        onClick={zoomIn}
        className="w-7 h-7 rounded-full flex items-center justify-center tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
