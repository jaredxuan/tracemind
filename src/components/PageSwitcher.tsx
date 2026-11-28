import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export function PageSwitcher() {
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const createPage = useCanvasStore((s) => s.createPage);
  const switchPage = useCanvasStore((s) => s.switchPage);
  const renamePage = useCanvasStore((s) => s.renamePage);
  const deletePage = useCanvasStore((s) => s.deletePage);

  const [isOpen, setIsOpen] = useState(false);
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeIndex = Math.max(
    0,
    pages.findIndex((page) => page.id === activePageId),
  );
  const activePage = pages[activeIndex];

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setEditingPageId(null);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  const commitRename = async () => {
    if (!editingPageId) return;
    const targetId = editingPageId;
    const nextTitle = draftTitle;
    setEditingPageId(null);
    await renamePage(targetId, nextTitle);
  };

  return (
    <div ref={containerRef} className="fixed top-4 left-4 z-30">
      <div className="flex items-center gap-1 p-1 rounded-2xl border border-zinc-200/90 bg-white/90 text-zinc-800 shadow-md shadow-zinc-900/5 backdrop-blur-xl transition-colors duration-200 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:text-zinc-100 dark:shadow-black/40">
        {/* Brand Badge */}
        <div className="flex items-center gap-1.5 pl-2 pr-1.5 text-xs font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          <span className="w-2 h-2 rounded-full bg-indigo-500" />
          <span>TraceMind</span>
        </div>

        <div className="w-px h-4 bg-zinc-200 dark:bg-zinc-700" />

        {/* Active Page Dropdown Trigger */}
        <button
          type="button"
          data-testid="page-switcher-trigger"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex items-center gap-1.5 h-7 px-2 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
        >
          <Layers className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
          <span className="max-w-28 truncate">{activePage?.title ?? '第 1 页'}</span>
          <span className="text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
            {pages.length > 0 ? `${activeIndex + 1}/${pages.length}` : '1/1'}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {/* Quick Create Page Button */}
        <button
          type="button"
          data-testid="page-create-quick"
          title="新建画布页"
          aria-label="新建画布页"
          onClick={() => {
            void createPage();
          }}
          className="w-7 h-7 rounded-xl flex items-center justify-center text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Pages Popover Drawer */}
      {isOpen && (
        <div
          data-testid="page-switcher-menu"
          className="mt-2 w-64 rounded-2xl border border-zinc-200/90 bg-white/95 p-2 shadow-xl shadow-zinc-900/10 backdrop-blur-xl dark:border-zinc-700/80 dark:bg-zinc-900/95 dark:shadow-black/50"
        >
          <div className="flex items-center justify-between px-2 py-1 mb-1">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              画板页面 ({pages.length})
            </span>
          </div>

          <div className="max-h-60 overflow-y-auto space-y-1">
            {pages.map((page, index) => {
              const isActive = page.id === activePageId;
              const isEditing = editingPageId === page.id;

              return (
                <div
                  key={page.id}
                  data-testid={`page-item-${index}`}
                  className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-xs transition-colors ${
                    isActive
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800'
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
                            setEditingPageId(null);
                          }
                        }}
                        className="w-full px-1.5 py-0.5 rounded bg-white text-zinc-900 text-xs outline-none border border-indigo-500"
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
                        className="flex-1 flex items-center gap-2 text-left truncate"
                      >
                        <span className="text-[10px] opacity-60 tabular-nums">
                          {index + 1}.
                        </span>
                        <span className="truncate font-medium">{page.title}</span>
                      </button>

                      <button
                        type="button"
                        title="重命名页面"
                        aria-label={`重命名 ${page.title}`}
                        onClick={() => {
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
            })}
          </div>

          <button
            type="button"
            data-testid="page-create-menu"
            onClick={() => {
              void createPage();
              setIsOpen(false);
            }}
            className="mt-2 w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border border-dashed border-zinc-300 text-xs font-medium text-zinc-600 hover:border-zinc-400 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-800/70 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建画板页</span>
          </button>
        </div>
      )}
    </div>
  );
}
