import { create } from 'zustand';
import {
  AddStrokeCommand,
  AddStrokesCommand,
  ClearPageCommand,
  DARK_INK_PALETTE,
  DEFAULT_TOOL_SIZES,
  EraseStrokesCommand,
  HIGHLIGHTER_PALETTE,
  HistoryManager,
  LIGHT_INK_PALETTE,
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
  computeStrokeBoundingBox,
  type DrawTool,
  type IndexedStrokeSnapshot,
  type PageDocument,
  type PaperBackground,
  type StorageDelta,
  type Stroke,
  type StrokePoint,
  type ThemeMode,
  type ToolSizes,
} from '../core/canvas/index.ts';
import {
  createDefaultPage,
  createWorkspaceRepository,
  type WorkspacePreferences,
  type WorkspaceRepository,
} from '../core/storage/index.ts';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface ViewportDimensions {
  readonly width: number;
  readonly height: number;
}

export interface CanvasStoreState {
  readonly isHydrated: boolean;
  readonly isLoadingPage: boolean;
  readonly saveStatus: SaveStatus;
  readonly storageError: string | null;
  readonly viewportSize: ViewportDimensions;

  readonly theme: ThemeMode;
  readonly activeTool: DrawTool;
  readonly penColor: string;
  readonly highlighterColor: string;
  readonly toolSizes: ToolSizes;

  readonly pages: readonly PageDocument[];
  readonly activePageId: string;
  readonly strokes: readonly Stroke[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;

  hydrate: () => Promise<void>;
  setViewportSize: (size: ViewportDimensions) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setTool: (tool: DrawTool) => void;
  setActiveColor: (color: string) => void;
  setToolSize: (tool: DrawTool, size: number) => void;
  setPaperBackground: (background: PaperBackground) => void;

  commitStroke: (points: readonly StrokePoint[]) => void;
  commitBatchStrokes: (strokes: readonly Stroke[], label?: string) => void;
  eraseStrokesByIds: (ids: readonly string[]) => void;
  clearCurrentPage: () => void;
  undo: () => void;
  redo: () => void;

  createPage: () => Promise<void>;
  switchPage: (pageId: string) => Promise<void>;
  renamePage: (pageId: string, title: string) => Promise<void>;
  deletePage: (pageId: string) => Promise<void>;
}

const historyManager = new HistoryManager(100);
const repository: WorkspaceRepository = createWorkspaceRepository();

let hydratePromise: Promise<void> | null = null;
let writeChain: Promise<void> = Promise.resolve();
let pendingWriteCount = 0;
let activeSwitchRequestId = 0;

function syncDocumentThemeClass(theme: ThemeMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

function buildPreferencesSnapshot(state: CanvasStoreState): WorkspacePreferences {
  return {
    activePageId: state.activePageId || null,
    theme: state.theme,
    activeTool: state.activeTool,
    penColor: state.penColor,
    highlighterColor: state.highlighterColor,
    toolSizes: state.toolSizes,
  };
}

function adaptDefaultInkOnThemeSwitch(penColor: string, nextTheme: ThemeMode): string {
  const lightDefault = LIGHT_INK_PALETTE[0] ?? '#18181b';
  const darkDefault = DARK_INK_PALETTE[0] ?? '#f4f4f5';

  if (nextTheme === 'dark' && penColor.toLowerCase() === lightDefault.toLowerCase()) {
    return darkDefault;
  }
  if (nextTheme === 'light' && penColor.toLowerCase() === darkDefault.toLowerCase()) {
    return lightDefault;
  }
  return penColor;
}

export const useCanvasStore = create<CanvasStoreState>((set, get) => {
  const enqueueWrite = (task: () => Promise<void>): Promise<void> => {
    pendingWriteCount += 1;
    set({ saveStatus: 'saving', storageError: null });

    const run = writeChain.then(task);
    writeChain = run
      .then(() => {
        pendingWriteCount = Math.max(0, pendingWriteCount - 1);
        if (pendingWriteCount === 0) {
          set({ saveStatus: 'saved' });
        }
      })
      .catch((error: unknown) => {
        pendingWriteCount = Math.max(0, pendingWriteCount - 1);
        const message =
          error instanceof Error ? error.message : '本地持久化写入失败';
        set({ saveStatus: 'error', storageError: message });
      });

    return writeChain;
  };

  const persistDelta = (delta: StorageDelta): void => {
    if (delta.upserts.length === 0 && delta.deleteIds.length === 0) {
      return;
    }
    void enqueueWrite(() => repository.applyStrokeDelta(delta));
  };

  const persistPreferences = (): void => {
    const prefs = buildPreferencesSnapshot(get());
    void enqueueWrite(() => repository.savePreferences(prefs));
  };

  return {
    isHydrated: false,
    isLoadingPage: false,
    saveStatus: 'idle',
    storageError: null,
    viewportSize: {
      width: typeof window !== 'undefined' ? window.innerWidth : 1280,
      height: typeof window !== 'undefined' ? window.innerHeight : 720,
    },

    theme: 'light',
    activeTool: 'pen',
    penColor: LIGHT_INK_PALETTE[0] ?? '#18181b',
    highlighterColor: HIGHLIGHTER_PALETTE[0] ?? '#fde047',
    toolSizes: { ...DEFAULT_TOOL_SIZES },

    pages: [],
    activePageId: '',
    strokes: [],
    canUndo: false,
    canRedo: false,

    hydrate: async () => {
      if (get().isHydrated) {
        return;
      }
      if (hydratePromise) {
        return hydratePromise;
      }

      hydratePromise = (async () => {
        try {
          const workspace = await repository.loadWorkspace();
          syncDocumentThemeClass(workspace.preferences.theme);

          set({
            isHydrated: true,
            saveStatus: 'saved',
            storageError: null,
            theme: workspace.preferences.theme,
            activeTool: workspace.preferences.activeTool,
            penColor: workspace.preferences.penColor,
            highlighterColor: workspace.preferences.highlighterColor,
            toolSizes: workspace.preferences.toolSizes,
            pages: workspace.pages,
            activePageId: workspace.activePageId,
            strokes: workspace.strokes,
            canUndo: historyManager.canUndo(workspace.activePageId),
            canRedo: historyManager.canRedo(workspace.activePageId),
          });
        } catch (error: unknown) {
          const fallbackPage = createDefaultPage(0);
          const message =
            error instanceof Error
              ? error.message
              : '无法访问 IndexedDB，当前以临时内存模式运行';
          syncDocumentThemeClass('light');
          set({
            isHydrated: true,
            saveStatus: 'error',
            storageError: message,
            pages: [fallbackPage],
            activePageId: fallbackPage.id,
            strokes: [],
          });
        } finally {
          hydratePromise = null;
        }
      })();

      return hydratePromise;
    },

    setViewportSize: (viewportSize) => {
      const prev = get().viewportSize;
      if (prev.width === viewportSize.width && prev.height === viewportSize.height) {
        return;
      }
      set({ viewportSize });
    },

    setTheme: (theme) => {
      const state = get();
      const nextPenColor = adaptDefaultInkOnThemeSwitch(state.penColor, theme);
      syncDocumentThemeClass(theme);
      set({ theme, penColor: nextPenColor });
      persistPreferences();
    },

    toggleTheme: () => {
      const nextTheme: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
      get().setTheme(nextTheme);
    },

    setTool: (activeTool) => {
      set({ activeTool });
      persistPreferences();
    },

    setActiveColor: (color) => {
      const tool = get().activeTool;
      if (tool === 'highlighter') {
        set({ highlighterColor: color });
      } else {
        set({ penColor: color });
      }
      persistPreferences();
    },

    setToolSize: (tool, size) => {
      const clamped = Math.max(1, Math.min(72, size));
      set((state) => ({
        toolSizes: {
          ...state.toolSizes,
          [tool]: clamped,
        },
      }));
      persistPreferences();
    },

    setPaperBackground: (background) => {
      const state = get();
      const activePage = state.pages.find((page) => page.id === state.activePageId);
      if (!activePage || activePage.background === background) {
        return;
      }

      const updatedPage: PageDocument = {
        ...activePage,
        background,
        updatedAt: Date.now(),
      };

      set({
        pages: state.pages.map((page) =>
          page.id === updatedPage.id ? updatedPage : page,
        ),
      });

      void enqueueWrite(() => repository.savePage(updatedPage));
    },

    commitStroke: (points) => {
      if (points.length === 0) {
        return;
      }

      const state = get();
      const tool = state.activeTool === 'eraser' ? 'pen' : state.activeTool;
      const color = tool === 'highlighter' ? state.highlighterColor : state.penColor;
      const size = state.toolSizes[tool];
      const opacity = PEN_HIGHLIGHTER_DEFAULT_OPACITY[tool];

      const stroke: Stroke = {
        id: crypto.randomUUID(),
        pageId: state.activePageId,
        points: [...points],
        style: {
          tool,
          color,
          size,
          opacity,
        },
        bbox: computeStrokeBoundingBox(points, size),
        createdAt: Date.now(),
      };

      const command = new AddStrokeCommand(stroke);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    commitBatchStrokes: (batchStrokes, label = 'Commit AI annotations') => {
      if (batchStrokes.length === 0) {
        return;
      }
      const state = get();
      const normalized = batchStrokes.map((s) =>
        s.pageId === state.activePageId ? s : { ...s, pageId: state.activePageId },
      );

      const command = new AddStrokesCommand(state.activePageId, normalized, label);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    eraseStrokesByIds: (ids) => {
      if (ids.length === 0) {
        return;
      }

      const state = get();
      const idSet = new Set(ids);
      const targets: IndexedStrokeSnapshot[] = [];

      state.strokes.forEach((stroke, index) => {
        if (idSet.has(stroke.id)) {
          targets.push({ index, stroke });
        }
      });

      if (targets.length === 0) {
        return;
      }

      const command = new EraseStrokesCommand(state.activePageId, targets);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    clearCurrentPage: () => {
      const state = get();
      if (state.strokes.length === 0) {
        return;
      }

      const command = new ClearPageCommand(state.activePageId, state.strokes);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    undo: () => {
      const state = get();
      const result = historyManager.undo(state.activePageId, state.strokes);
      if (!result) {
        return;
      }

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    redo: () => {
      const state = get();
      const result = historyManager.redo(state.activePageId, state.strokes);
      if (!result) {
        return;
      }

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    createPage: async () => {
      const state = get();
      const maxOrder = state.pages.reduce(
        (max, page) => Math.max(max, page.order),
        -1,
      );
      const currentPage = state.pages.find((p) => p.id === state.activePageId);
      const nextOrder = maxOrder + 1;

      const newPage: PageDocument = {
        ...createDefaultPage(nextOrder, `第 ${state.pages.length + 1} 页`),
        background: currentPage?.background ?? 'dots',
      };

      set({
        pages: [...state.pages, newPage],
        activePageId: newPage.id,
        strokes: [],
        canUndo: false,
        canRedo: false,
      });

      const prefs = buildPreferencesSnapshot(get());
      await enqueueWrite(async () => {
        await repository.savePage(newPage);
        await repository.savePreferences(prefs);
      });
    },

    switchPage: async (pageId) => {
      const state = get();
      if (pageId === state.activePageId) {
        return;
      }
      if (!state.pages.some((page) => page.id === pageId)) {
        return;
      }

      const requestId = ++activeSwitchRequestId;
      set({
        activePageId: pageId,
        isLoadingPage: true,
        strokes: [],
        canUndo: historyManager.canUndo(pageId),
        canRedo: historyManager.canRedo(pageId),
      });

      persistPreferences();

      try {
        // Wait for any in-flight stroke writes to settle before reading the target page.
        await writeChain;
        const pageStrokes = await repository.loadPageStrokes(pageId);
        if (requestId !== activeSwitchRequestId) {
          return;
        }
        set({
          strokes: pageStrokes,
          isLoadingPage: false,
          canUndo: historyManager.canUndo(pageId),
          canRedo: historyManager.canRedo(pageId),
        });
      } catch (error: unknown) {
        if (requestId !== activeSwitchRequestId) {
          return;
        }
        const message =
          error instanceof Error ? error.message : '加载页面笔迹失败';
        set({
          isLoadingPage: false,
          saveStatus: 'error',
          storageError: message,
        });
      }
    },

    renamePage: async (pageId, title) => {
      const trimmed = title.trim();
      if (!trimmed) {
        return;
      }

      const state = get();
      const target = state.pages.find((p) => p.id === pageId);
      if (!target || target.title === trimmed) {
        return;
      }

      const updated: PageDocument = {
        ...target,
        title: trimmed,
        updatedAt: Date.now(),
      };

      set({
        pages: state.pages.map((p) => (p.id === pageId ? updated : p)),
      });

      await enqueueWrite(() => repository.savePage(updated));
    },

    deletePage: async (pageId) => {
      const state = get();
      if (state.pages.length <= 1) {
        return;
      }

      const targetIndex = state.pages.findIndex((p) => p.id === pageId);
      if (targetIndex === -1) {
        return;
      }

      const remaining = state.pages.filter((p) => p.id !== pageId);
      historyManager.clearPageHistory(pageId);

      const needSwitch = state.activePageId === pageId;
      const fallbackIndex = Math.min(targetIndex, remaining.length - 1);
      const nextActiveId = needSwitch
        ? (remaining[fallbackIndex]?.id ?? remaining[0]!.id)
        : state.activePageId;

      set({
        pages: remaining,
        activePageId: nextActiveId,
        ...(needSwitch ? { strokes: [], isLoadingPage: true } : {}),
        canUndo: historyManager.canUndo(nextActiveId),
        canRedo: historyManager.canRedo(nextActiveId),
      });

      const prefs = buildPreferencesSnapshot(get());
      await enqueueWrite(async () => {
        await repository.deletePageAndStrokes(pageId);
        await repository.savePreferences(prefs);
      });

      if (needSwitch) {
        const nextStrokes = await repository.loadPageStrokes(nextActiveId);
        if (get().activePageId === nextActiveId) {
          set({
            strokes: nextStrokes,
            isLoadingPage: false,
            canUndo: historyManager.canUndo(nextActiveId),
            canRedo: historyManager.canRedo(nextActiveId),
          });
        }
      }
    },
  };
});
