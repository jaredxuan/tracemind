import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export function SaveStatusIndicator() {
  const saveStatus = useCanvasStore((s) => s.saveStatus);
  const storageError = useCanvasStore((s) => s.storageError);
  const strokesCount = useCanvasStore((s) => s.strokes.length);

  return (
    <div
      data-testid="save-status"
      title={storageError ?? '所有笔迹已自动持久化至浏览器 IndexedDB'}
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl border border-zinc-200/90 bg-white/90 text-xs text-zinc-600 shadow-md shadow-zinc-900/5 backdrop-blur-xl transition-colors duration-200 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:text-zinc-300 dark:shadow-black/40"
    >
      {saveStatus === 'saving' && (
        <>
          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
          <span className="hidden md:inline">保存中</span>
        </>
      )}

      {saveStatus === 'error' && (
        <>
          <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
          <span className="hidden md:inline text-amber-600 dark:text-amber-400">存储异常</span>
        </>
      )}

      {(saveStatus === 'saved' || saveStatus === 'idle') && (
        <>
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          <span className="hidden md:inline">已本地保存</span>
        </>
      )}

      <span className="hidden md:inline w-px h-3 bg-zinc-200 dark:bg-zinc-700" />
      <span data-testid="stroke-count" className="tabular-nums text-zinc-400 dark:text-zinc-500">
        {strokesCount} 笔
      </span>
    </div>
  );
}
