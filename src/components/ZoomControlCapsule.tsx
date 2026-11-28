import { Minus, Plus } from 'lucide-react';
import { MAX_VIEWPORT_SCALE, MIN_VIEWPORT_SCALE } from '../core/canvas/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export function ZoomControlCapsule() {
  const viewport = useCanvasStore((s) => s.viewport);
  const zoomIn = useCanvasStore((s) => s.zoomIn);
  const zoomOut = useCanvasStore((s) => s.zoomOut);
  const resetViewport = useCanvasStore((s) => s.resetViewport);

  const zoomPercent = Math.round(viewport.scale * 100);
  const isAtMin = viewport.scale <= MIN_VIEWPORT_SCALE + 1e-4;
  const isAtMax = viewport.scale >= MAX_VIEWPORT_SCALE - 1e-4;
  const isModified =
    Math.abs(viewport.scale - 1) > 1e-3 ||
    Math.abs(viewport.offsetX) > 1 ||
    Math.abs(viewport.offsetY) > 1;

  return (
    <div
      data-testid="zoom-control-capsule"
      role="group"
      aria-label="画布缩放控制"
      className="fixed bottom-32 left-4 lg:bottom-4 lg:left-4 z-20 flex items-center gap-0.5 p-1 rounded-2xl border border-zinc-200/90 bg-white/90 text-zinc-800 shadow-md shadow-zinc-900/5 backdrop-blur-xl transition-colors duration-200 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:text-zinc-100 dark:shadow-black/40"
    >
      <button
        type="button"
        data-testid="zoom-out-button"
        title="缩小视图"
        aria-label="缩小画布"
        disabled={isAtMin}
        onClick={zoomOut}
        className="w-7 h-7 rounded-xl flex items-center justify-center text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-35 disabled:cursor-not-allowed dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white transition-colors"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        data-testid="zoom-reset-button"
        title="点击重置至 100% 居中 (Ctrl/Cmd + 0)"
        aria-label={`当前缩放 ${zoomPercent}%，点击重置至 100% 居中`}
        onClick={resetViewport}
        className={`h-7 min-w-12 px-2 rounded-xl text-[11px] font-semibold tabular-nums transition-colors ${
          isModified
            ? 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60'
            : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800'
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
        className="w-7 h-7 rounded-xl flex items-center justify-center text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-35 disabled:cursor-not-allowed dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white transition-colors"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
