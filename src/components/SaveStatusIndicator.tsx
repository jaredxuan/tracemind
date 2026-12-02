import { AlertCircle, Loader2 } from 'lucide-react';
import { useCanvasStore } from '../store/useCanvasStore.ts';

/**
 * Quiet local persistence status indicator:
 * silent 6px indicator dot when synced, expands only when saving or on storage error.
 */
export function SaveStatusIndicator() {
  const saveStatus = useCanvasStore((s) => s.saveStatus);
  const storageError = useCanvasStore((s) => s.storageError);

  if (saveStatus === 'error') {
    return (
      <div
        data-testid="save-status"
        title={storageError ?? '本地存储异常'}
        className="flex items-center gap-1.5 h-8 px-2.5 rounded-full tm-glass text-[11px] font-medium text-amber-700 dark:text-amber-300"
      >
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        <span>存储异常</span>
      </div>
    );
  }

  return (
    <div
      data-testid="save-status"
      title={
        saveStatus === 'saving'
          ? '正在同步至浏览器本地存储...'
          : '已自动保存至本地 IndexedDB'
      }
      className="flex items-center justify-center w-7 h-7 rounded-full tm-subtle"
    >
      {saveStatus === 'saving' ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin tm-muted" />
      ) : (
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--tm-studio)] opacity-75" />
      )}
    </div>
  );
}
