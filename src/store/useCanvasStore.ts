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
  clampViewport,
  computeStrokeBoundingBox,
  createDefaultViewport,
  panViewport,
  stepZoomScale,
  zoomAtPoint,
  type DrawTool,
  type FolderDocument,
  type IndexedStrokeSnapshot,
  type PageDocument,
  type PaperBackground,
  type StorageDelta,
  type Stroke,
  type StrokePoint,
  type ThemeMode,
  type ToolSizes,
  type ViewportState,
} from '../core/canvas/index.ts';
import {
  createDefaultFolder,
  createDefaultPage,
  createDefaultPreferences,
  createWorkspaceRepository,
  type NewPageBackgroundMode,
  type WorkspacePreferences,
  type WorkspaceRepository,
} from '../core/storage/index.ts';
import type { WorkspaceBackupPageEntry } from '../core/export/index.ts';
import { buildSocraticDemoPreset } from '../core/demo/index.ts';
import type { InkFocusSelection } from '../core/vision/index.ts';
import { useAiTraceStore } from './useAiTraceStore.ts';
import { useTelemetryStore } from './useTelemetryStore.ts';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type WorkspaceManagerTab = 'files' | 'export';

export interface ViewportDimensions {
  readonly width: number;
  readonly height: number;
}

export interface CreatePageOptions {
  readonly title?: string;
  readonly background?: PaperBackground;
  readonly folderId?: string | null;
}

export interface CanvasStoreState {
  readonly isHydrated: boolean;
  readonly isLoadingPage: boolean;
  readonly saveStatus: SaveStatus;
  readonly storageError: string | null;
  readonly viewportSize: ViewportDimensions;
  readonly viewport: ViewportState;

  readonly isWorkspaceManagerOpen: boolean;
  readonly workspaceManagerTab: WorkspaceManagerTab;

  readonly theme: ThemeMode;
  readonly activeTool: DrawTool;
  readonly penColor: string;
  readonly highlighterColor: string;
  readonly toolSizes: ToolSizes;
  readonly showReferenceGrid: boolean;
  readonly pressureSensitivity: boolean;
  readonly strokeSmoothing: number;
  readonly confirmBeforeClear: boolean;
  readonly defaultNewPageBackground: NewPageBackgroundMode;
  readonly includeTelemetryDigest: boolean;

  readonly folders: readonly FolderDocument[];
  readonly pages: readonly PageDocument[];
  readonly activePageId: string;
  readonly strokes: readonly Stroke[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly isFocusMode: boolean;
  readonly focusSelection: InkFocusSelection | null;

  hydrate: () => Promise<void>;
  setViewportSize: (size: ViewportDimensions) => void;
  setViewport: (next: ViewportState) => void;
  zoomAtScreenPoint: (targetScale: number, anchorX?: number, anchorY?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  panByDelta: (deltaScreenX: number, deltaScreenY: number) => void;
  resetViewport: () => void;
  openWorkspaceManager: (tab?: WorkspaceManagerTab) => void;
  closeWorkspaceManager: () => void;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setTool: (tool: DrawTool) => void;
  setFocusMode: (enabled: boolean) => void;
  toggleFocusMode: () => void;
  setFocusSelection: (selection: InkFocusSelection | null) => void;
  clearFocusSelection: () => void;
  setActiveColor: (color: string) => void;
  setToolSize: (tool: DrawTool, size: number) => void;
  setPaperBackground: (background: PaperBackground, pageId?: string) => void;
  setShowReferenceGrid: (show: boolean) => void;
  setPressureSensitivity: (enabled: boolean) => void;
  setStrokeSmoothing: (smoothing: number) => void;
  setConfirmBeforeClear: (confirm: boolean) => void;
  setDefaultNewPageBackground: (mode: NewPageBackgroundMode) => void;
  setIncludeTelemetryDigest: (enabled: boolean) => void;
  resetPreferencesToDefaults: () => void;

  commitStroke: (points: readonly StrokePoint[]) => void;
  commitBatchStrokes: (strokes: readonly Stroke[], label?: string) => void;
  eraseStrokesByIds: (ids: readonly string[]) => void;
  clearCurrentPage: () => void;
  undo: () => void;
  redo: () => void;

  createFolder: (name?: string) => Promise<FolderDocument | null>;
  renameFolder: (folderId: string, name: string) => Promise<void>;
  toggleFolderExpanded: (folderId: string) => void;
  deleteFolder: (folderId: string) => Promise<number>;
  movePageToFolder: (pageId: string, folderId: string | null) => Promise<void>;

  createPage: (options?: CreatePageOptions) => Promise<void>;
  launchInteractiveDemoPage: () => Promise<void>;
  duplicatePage: (pageId: string) => Promise<void>;
  switchPage: (pageId: string) => Promise<void>;
  renamePage: (pageId: string, title: string) => Promise<void>;
  deletePage: (pageId: string) => Promise<void>;
  importWorkspacePages: (
    entries: readonly WorkspaceBackupPageEntry[],
    folders?: readonly FolderDocument[],
  ) => Promise<number>;
  loadPageStrokesSnapshot: (pageId: string) => Promise<readonly Stroke[]>;
  loadAllPagesStrokesForPreview: () => Promise<Record<string, Stroke[]>>;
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
    showReferenceGrid: state.showReferenceGrid,
    pressureSensitivity: state.pressureSensitivity,
    strokeSmoothing: state.strokeSmoothing,
    confirmBeforeClear: state.confirmBeforeClear,
    defaultNewPageBackground: state.defaultNewPageBackground,
    includeTelemetryDigest: state.includeTelemetryDigest,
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
    viewport: createDefaultViewport(),

    isWorkspaceManagerOpen: false,
    workspaceManagerTab: 'files',

    theme: 'light',
    activeTool: 'pen',
    penColor: LIGHT_INK_PALETTE[0] ?? '#18181b',
    highlighterColor: HIGHLIGHTER_PALETTE[0] ?? '#fde047',
    toolSizes: { ...DEFAULT_TOOL_SIZES },
    showReferenceGrid: false,
    pressureSensitivity: true,
    strokeSmoothing: 0.5,
    confirmBeforeClear: true,
    defaultNewPageBackground: 'inherit',
    includeTelemetryDigest: true,

    folders: [],
    pages: [],
    activePageId: '',
    strokes: [],
    canUndo: false,
    canRedo: false,
    isFocusMode: false,
    focusSelection: null,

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
            showReferenceGrid: workspace.preferences.showReferenceGrid ?? false,
            pressureSensitivity: workspace.preferences.pressureSensitivity ?? true,
            strokeSmoothing: workspace.preferences.strokeSmoothing ?? 0.5,
            confirmBeforeClear: workspace.preferences.confirmBeforeClear ?? true,
            defaultNewPageBackground:
              workspace.preferences.defaultNewPageBackground ?? 'inherit',
            includeTelemetryDigest:
              workspace.preferences.includeTelemetryDigest ?? true,
            folders: workspace.folders,
            pages: workspace.pages,
            activePageId: workspace.activePageId,
            strokes: workspace.strokes,
            canUndo: historyManager.canUndo(workspace.activePageId),
            canRedo: historyManager.canRedo(workspace.activePageId),
          });
          useAiTraceStore.getState().syncActivePage(workspace.activePageId);
          useTelemetryStore.getState().syncActivePage(workspace.activePageId);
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
            folders: [],
            pages: [fallbackPage],
            activePageId: fallbackPage.id,
            strokes: [],
          });
          useAiTraceStore.getState().syncActivePage(fallbackPage.id);
          useTelemetryStore.getState().syncActivePage(fallbackPage.id);
        } finally {
          hydratePromise = null;
        }
      })();

      return hydratePromise;
    },

    setViewportSize: (viewportSize) => {
      const state = get();
      const prev = state.viewportSize;
      if (prev.width === viewportSize.width && prev.height === viewportSize.height) {
        return;
      }
      const clamped = clampViewport(
        state.viewport,
        viewportSize.width,
        viewportSize.height,
        viewportSize.width,
        viewportSize.height,
      );
      set({ viewportSize, viewport: clamped });
    },

    setViewport: (next) => {
      const { viewportSize } = get();
      set({
        viewport: clampViewport(
          next,
          viewportSize.width,
          viewportSize.height,
          viewportSize.width,
          viewportSize.height,
        ),
      });
    },

    zoomAtScreenPoint: (targetScale, anchorX, anchorY) => {
      const { viewport, viewportSize } = get();
      const resolvedAnchorX = anchorX ?? viewportSize.width / 2;
      const resolvedAnchorY = anchorY ?? viewportSize.height / 2;
      set({
        viewport: zoomAtPoint(
          viewport,
          targetScale,
          resolvedAnchorX,
          resolvedAnchorY,
          viewportSize.width,
          viewportSize.height,
          viewportSize.width,
          viewportSize.height,
        ),
      });
    },

    zoomIn: () => {
      const { viewport, zoomAtScreenPoint } = get();
      zoomAtScreenPoint(stepZoomScale(viewport.scale, 1));
    },

    zoomOut: () => {
      const { viewport, zoomAtScreenPoint } = get();
      zoomAtScreenPoint(stepZoomScale(viewport.scale, -1));
    },

    panByDelta: (deltaScreenX, deltaScreenY) => {
      const { viewport, viewportSize } = get();
      set({
        viewport: panViewport(
          viewport,
          deltaScreenX,
          deltaScreenY,
          viewportSize.width,
          viewportSize.height,
          viewportSize.width,
          viewportSize.height,
        ),
      });
    },

    resetViewport: () => {
      set({ viewport: createDefaultViewport() });
    },

    openWorkspaceManager: (tab = 'files') =>
      set({
        isWorkspaceManagerOpen: true,
        workspaceManagerTab: tab,
      }),

    closeWorkspaceManager: () =>
      set({
        isWorkspaceManagerOpen: false,
      }),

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
      set({ activeTool, isFocusMode: false, focusSelection: null });
      persistPreferences();
    },

    setFocusMode: (enabled) =>
      set((state) => ({
        isFocusMode: enabled,
        ...(enabled ? {} : state.focusSelection ? {} : {}),
      })),

    toggleFocusMode: () =>
      set((state) => ({
        isFocusMode: !state.isFocusMode,
        focusSelection: null,
      })),

    setFocusSelection: (focusSelection) => set({ focusSelection }),

    clearFocusSelection: () => set({ focusSelection: null }),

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

    setPaperBackground: (background, pageId) => {
      const state = get();
      const targetId = pageId ?? state.activePageId;
      const targetPage = state.pages.find((page) => page.id === targetId);
      if (!targetPage || targetPage.background === background) {
        return;
      }

      const updatedPage: PageDocument = {
        ...targetPage,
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

    setShowReferenceGrid: (showReferenceGrid) => {
      set({ showReferenceGrid });
      persistPreferences();
    },

    setPressureSensitivity: (pressureSensitivity) => {
      set({ pressureSensitivity });
      persistPreferences();
    },

    setStrokeSmoothing: (strokeSmoothing) => {
      const clamped = Math.max(0.15, Math.min(0.85, strokeSmoothing));
      set({ strokeSmoothing: clamped });
      persistPreferences();
    },

    setConfirmBeforeClear: (confirmBeforeClear) => {
      set({ confirmBeforeClear });
      persistPreferences();
    },

    setDefaultNewPageBackground: (defaultNewPageBackground) => {
      set({ defaultNewPageBackground });
      persistPreferences();
    },

    setIncludeTelemetryDigest: (includeTelemetryDigest) => {
      set({ includeTelemetryDigest });
      persistPreferences();
    },

    resetPreferencesToDefaults: () => {
      const defaults = createDefaultPreferences(get().activePageId || null);
      syncDocumentThemeClass(defaults.theme);
      set({
        theme: defaults.theme,
        activeTool: defaults.activeTool,
        penColor: defaults.penColor,
        highlighterColor: defaults.highlighterColor,
        toolSizes: defaults.toolSizes,
        showReferenceGrid: defaults.showReferenceGrid ?? false,
        pressureSensitivity: defaults.pressureSensitivity ?? true,
        strokeSmoothing: defaults.strokeSmoothing ?? 0.5,
        confirmBeforeClear: defaults.confirmBeforeClear ?? true,
        defaultNewPageBackground: defaults.defaultNewPageBackground ?? 'inherit',
        includeTelemetryDigest: defaults.includeTelemetryDigest ?? true,
      });
      persistPreferences();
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

      useTelemetryStore
        .getState()
        .recordStroke(
          state.activePageId,
          stroke,
          state.viewportSize.width,
          state.viewportSize.height,
          stroke.createdAt,
        );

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

      useTelemetryStore.getState().recordErase(
        state.activePageId,
        targets.map((entry) => entry.stroke),
        state.viewportSize.width,
        state.viewportSize.height,
      );

      persistDelta(result.delta);
    },

    clearCurrentPage: () => {
      const state = get();
      useTelemetryStore.getState().resetPage(state.activePageId);
      set({ focusSelection: null });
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

      if (result.delta.deleteIds.length > 0) {
        const deletedIdSet = new Set(result.delta.deleteIds);
        const undoneStrokes = state.strokes.filter((s) => deletedIdSet.has(s.id));
        useTelemetryStore
          .getState()
          .recordUndo(
            state.activePageId,
            undoneStrokes,
            state.viewportSize.width,
            state.viewportSize.height,
          );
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

    createFolder: async (name) => {
      const state = get();
      const maxOrder = state.folders.reduce(
        (max, folder) => Math.max(max, folder.order),
        -1,
      );
      const nextOrder = maxOrder + 1;
      const cleanName = name?.trim() || `新建文件夹 ${state.folders.length + 1}`;
      const newFolder = createDefaultFolder(nextOrder, cleanName);

      set({
        folders: [...state.folders, newFolder],
      });

      await enqueueWrite(() => repository.saveFolder(newFolder));
      return newFolder;
    },

    renameFolder: async (folderId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const state = get();
      const target = state.folders.find((f) => f.id === folderId);
      if (!target || target.name === trimmed) return;

      const updated: FolderDocument = {
        ...target,
        name: trimmed,
        updatedAt: Date.now(),
      };

      set({
        folders: state.folders.map((f) => (f.id === folderId ? updated : f)),
      });

      await enqueueWrite(() => repository.saveFolder(updated));
    },

    toggleFolderExpanded: (folderId) => {
      const state = get();
      const target = state.folders.find((f) => f.id === folderId);
      if (!target) return;

      const updated: FolderDocument = {
        ...target,
        isExpanded: !(target.isExpanded ?? true),
        updatedAt: Date.now(),
      };

      set({
        folders: state.folders.map((f) => (f.id === folderId ? updated : f)),
      });

      void enqueueWrite(() => repository.saveFolder(updated));
    },

    deleteFolder: async (folderId) => {
      const state = get();
      if (!state.folders.some((f) => f.id === folderId)) {
        return 0;
      }

      const now = Date.now();
      let movedCount = 0;
      const updatedPages = state.pages.map((page) => {
        if (page.folderId === folderId) {
          movedCount += 1;
          return {
            ...page,
            folderId: null,
            updatedAt: now,
          };
        }
        return page;
      });

      set({
        folders: state.folders.filter((f) => f.id !== folderId),
        pages: updatedPages,
      });

      await enqueueWrite(() => repository.deleteFolderAndMovePagesToRoot(folderId));
      return movedCount;
    },

    movePageToFolder: async (pageId, folderId) => {
      const state = get();
      const targetPage = state.pages.find((p) => p.id === pageId);
      if (!targetPage) return;

      const normalizedFolderId =
        folderId && state.folders.some((f) => f.id === folderId) ? folderId : null;
      if ((targetPage.folderId ?? null) === normalizedFolderId) {
        return;
      }

      const updatedPage: PageDocument = {
        ...targetPage,
        folderId: normalizedFolderId,
        updatedAt: Date.now(),
      };

      set({
        pages: state.pages.map((p) => (p.id === pageId ? updatedPage : p)),
      });

      await enqueueWrite(() => repository.savePage(updatedPage));
    },

    createPage: async (options) => {
      const state = get();
      const maxOrder = state.pages.reduce(
        (max, page) => Math.max(max, page.order),
        -1,
      );
      const currentPage = state.pages.find((p) => p.id === state.activePageId);
      const nextOrder = maxOrder + 1;

      const resolvedBackground: PaperBackground =
        options?.background ??
        (state.defaultNewPageBackground === 'inherit'
          ? (currentPage?.background ?? 'dots')
          : state.defaultNewPageBackground);

      const resolvedTitle =
        options?.title?.trim() || `第 ${state.pages.length + 1} 页`;

      const rawFolderId =
        options?.folderId !== undefined
          ? options.folderId
          : (currentPage?.folderId ?? null);
      const resolvedFolderId =
        rawFolderId && state.folders.some((f) => f.id === rawFolderId)
          ? rawFolderId
          : null;

      const newPage: PageDocument = createDefaultPage(
        nextOrder,
        resolvedTitle,
        resolvedBackground,
        resolvedFolderId,
      );

      useTelemetryStore.getState().resetPage(state.activePageId);
      set({
        pages: [...state.pages, newPage],
        activePageId: newPage.id,
        viewport: createDefaultViewport(),
        strokes: [],
        canUndo: false,
        canRedo: false,
        focusSelection: null,
      });
      useAiTraceStore.getState().syncActivePage(newPage.id);
      useTelemetryStore.getState().resetPage(newPage.id);

      const prefs = buildPreferencesSnapshot(get());
      await enqueueWrite(async () => {
        await repository.savePage(newPage);
        await repository.savePreferences(prefs);
      });
    },

    launchInteractiveDemoPage: async () => {
      const state = get();
      const maxOrder = state.pages.reduce(
        (max, page) => Math.max(max, page.order),
        -1,
      );
      const demoCount = state.pages.filter((p) =>
        p.title.startsWith('v1.1 演示'),
      ).length;
      const suffix = demoCount > 0 ? ` (${demoCount + 1})` : '';
      const now = Date.now();
      const pageId = createDefaultPage(
        maxOrder + 1,
        `v1.1 演示 · 几何辅助线${suffix}`,
        'dots',
        null,
      ).id;

      const scenario = buildSocraticDemoPreset(
        pageId,
        state.viewportSize.width,
        state.viewportSize.height,
        now,
      );

      const newPage: PageDocument = {
        id: pageId,
        title: `v1.1 演示 · 几何辅助线${suffix}`,
        order: maxOrder + 1,
        background: scenario.paperBackground,
        folderId: null,
        createdAt: now,
        updatedAt: now,
      };

      const prevPageId = state.activePageId;
      useTelemetryStore.getState().resetPage(prevPageId);
      set({
        pages: [...state.pages, newPage],
        activePageId: newPage.id,
        viewport: createDefaultViewport(),
        strokes: [...scenario.baselineStrokes],
        canUndo: false,
        canRedo: false,
        isFocusMode: false,
        focusSelection: null,
      });

      useTelemetryStore.getState().seedSnapshot(newPage.id, scenario.telemetrySnapshot, now);
      useTelemetryStore.getState().setShowFrictionHeatmap(true);
      useAiTraceStore.getState().syncActivePage(newPage.id);
      useAiTraceStore.getState().startInteractiveDemoSession({
        pageId: newPage.id,
        width: scenario.width,
        height: scenario.height,
        result: scenario.scanResult,
        baselineStrokeIds: scenario.baselineStrokes.map((s) => s.id),
        userPrompt: scenario.userPrompt,
        anchorHintSummary: scenario.anchorHintSummary,
      });

      const prefs = buildPreferencesSnapshot(get());
      await enqueueWrite(async () => {
        await repository.savePage(newPage);
        await repository.applyStrokeDelta({
          upserts: [...scenario.baselineStrokes],
          deleteIds: [],
        });
        await repository.savePreferences(prefs);
      });
    },

    duplicatePage: async (pageId) => {
      if (!get().pages.some((p) => p.id === pageId)) return;

      await writeChain;
      const postWriteState = get();
      if (!postWriteState.pages.some((p) => p.id === pageId)) return;

      const sourceStrokes =
        pageId === postWriteState.activePageId && !postWriteState.isLoadingPage
          ? postWriteState.strokes
          : await repository.loadPageStrokes(pageId);

      const latestState = get();
      const sourcePage = latestState.pages.find((p) => p.id === pageId);
      if (!sourcePage) return;

      // Invalidate any overlapping switchPage load before promoting the duplicated page
      activeSwitchRequestId += 1;

      const maxOrder = latestState.pages.reduce(
        (max, page) => Math.max(max, page.order),
        -1,
      );
      const now = Date.now();
      const duplicatedPage = createDefaultPage(
        maxOrder + 1,
        `${sourcePage.title} (副本)`,
        sourcePage.background,
        sourcePage.folderId ?? null,
      );

      const clonedStrokes: Stroke[] = sourceStrokes.map((st, idx) => ({
        ...st,
        id: crypto.randomUUID(),
        pageId: duplicatedPage.id,
        points: st.points.map((pt) => ({ ...pt })),
        style: { ...st.style },
        bbox: { ...st.bbox },
        createdAt: now + idx,
        ...(st.textAnnotation
          ? { textAnnotation: { ...st.textAnnotation } }
          : {}),
      }));

      useTelemetryStore.getState().resetPage(latestState.activePageId);
      set({
        pages: [...latestState.pages, duplicatedPage],
        activePageId: duplicatedPage.id,
        viewport: createDefaultViewport(),
        isLoadingPage: false,
        strokes: clonedStrokes,
        canUndo: historyManager.canUndo(duplicatedPage.id),
        canRedo: historyManager.canRedo(duplicatedPage.id),
      });
      useAiTraceStore.getState().syncActivePage(duplicatedPage.id);
      useTelemetryStore.getState().resetPage(duplicatedPage.id);

      const prefs = buildPreferencesSnapshot(get());
      await enqueueWrite(async () => {
        await repository.importPagesWithStrokes([
          { page: duplicatedPage, strokes: clonedStrokes },
        ]);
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

      const prevPageId = state.activePageId;
      useTelemetryStore.getState().resetPage(prevPageId);
      useTelemetryStore.getState().resetPage(pageId);

      const requestId = ++activeSwitchRequestId;
      set({
        activePageId: pageId,
        viewport: createDefaultViewport(),
        isLoadingPage: true,
        strokes: [],
        canUndo: historyManager.canUndo(pageId),
        canRedo: historyManager.canRedo(pageId),
        focusSelection: null,
      });
      useAiTraceStore.getState().syncActivePage(pageId);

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
        ...(needSwitch
          ? {
              viewport: createDefaultViewport(),
              strokes: [],
              isLoadingPage: true,
            }
          : {}),
        canUndo: historyManager.canUndo(nextActiveId),
        canRedo: historyManager.canRedo(nextActiveId),
      });
      useAiTraceStore.getState().removePageData(pageId, nextActiveId);
      useTelemetryStore.getState().resetPage(pageId);
      useTelemetryStore.getState().syncActivePage(nextActiveId);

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

    importWorkspacePages: async (entries, importedFolders = []) => {
      if (entries.length === 0) return 0;
      await writeChain;

      const state = get();
      let maxFolderOrder = state.folders.reduce(
        (max, f) => Math.max(max, f.order),
        -1,
      );
      const normalizedFolders = importedFolders.map((folder) => {
        maxFolderOrder += 1;
        return { ...folder, order: maxFolderOrder };
      });

      let maxOrder = state.pages.reduce((max, p) => Math.max(max, p.order), -1);
      const normalizedEntries = entries.map((entry) => {
        maxOrder += 1;
        return {
          page: { ...entry.page, order: maxOrder },
          strokes: entry.strokes,
        };
      });

      const firstImported = normalizedEntries[0]!;
      const nextFolders = [...state.folders, ...normalizedFolders];
      const nextPages = [
        ...state.pages,
        ...normalizedEntries.map((item) => item.page),
      ];

      set({
        folders: nextFolders,
        pages: nextPages,
        activePageId: firstImported.page.id,
        viewport: createDefaultViewport(),
        strokes: [...firstImported.strokes],
        canUndo: historyManager.canUndo(firstImported.page.id),
        canRedo: historyManager.canRedo(firstImported.page.id),
      });
      useAiTraceStore.getState().syncActivePage(firstImported.page.id);
      useTelemetryStore.getState().resetPage(state.activePageId);
      useTelemetryStore.getState().resetPage(firstImported.page.id);

      const prefs = buildPreferencesSnapshot(get());
      await enqueueWrite(async () => {
        await repository.importPagesWithStrokes(normalizedEntries, normalizedFolders);
        await repository.savePreferences(prefs);
      });

      return normalizedEntries.length;
    },

    loadPageStrokesSnapshot: async (pageId) => {
      const state = get();
      if (pageId === state.activePageId) {
        return state.strokes;
      }
      try {
        await writeChain;
        return await repository.loadPageStrokes(pageId);
      } catch {
        return [];
      }
    },

    loadAllPagesStrokesForPreview: async () => {
      try {
        await writeChain;
        const grouped = await repository.loadAllStrokesGroupedByPage();
        const state = get();
        if (state.activePageId) {
          grouped[state.activePageId] = [...state.strokes];
        }
        return grouped;
      } catch {
        const state = get();
        return state.activePageId ? { [state.activePageId]: [...state.strokes] } : {};
      }
    },
  };
});
