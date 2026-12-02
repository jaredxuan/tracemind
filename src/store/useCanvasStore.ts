import { create } from 'zustand';
import {
  DEFAULT_CANONICAL_PAGE_HEIGHT,
  DEFAULT_CANONICAL_PAGE_WIDTH,
  DEFAULT_TOOL_SIZES,
  HIGHLIGHTER_PALETTE,
  HistoryManager,
  LIGHT_INK_PALETTE,
  STROKE_SMOOTHING_LIMITS,
  TOOL_SIZE_LIMITS,
  clampViewport,
  computeFitPageViewport,
  isShapeTool,
  panViewport,
  resolvePageDimensions,
  stepZoomScale,
  zoomAtPoint,
  type DrawTool,
  type FolderDocument,
  type PageDocument,
  type PageReferenceImage,
  type PaperBackground,
  type ShapeKind,
  type StorageDelta,
  type Stroke,
  type StrokePoint,
  type ThemeMode,
  type ToolSizes,
  type ViewportState,
} from '../core/canvas/index.ts';
import {
  createDefaultPage,
  createDefaultPreferences,
  getSharedWorkspaceRepository,
  type NewPageBackgroundMode,
  type WorkspaceRepository,
} from '../core/storage/index.ts';
import type { WorkspaceBackupPageEntry } from '../core/export/index.ts';
import type { InkFocusSelection } from '../core/vision/index.ts';
import { createCanvasImageActions, type ImportPageImageInput } from './canvasImageActions.ts';
import { createCanvasStrokeActions } from './canvasStrokeActions.ts';
import { createCanvasWorkspaceActions } from './canvasWorkspaceActions.ts';
import {
  adaptDefaultInkOnThemeSwitch,
  buildPreferencesSnapshot,
  resolveActivePageSize,
  syncDocumentThemeClass,
  type CreatePageOptions,
  type SaveStatus,
  type ViewportDimensions,
  type WorkspaceManagerTab,
} from './canvasStoreHelpers.ts';
import { useAiTraceStore } from './useAiTraceStore.ts';

export type {
  CreatePageOptions,
  SaveStatus,
  ViewportDimensions,
  WorkspaceManagerTab,
} from './canvasStoreHelpers.ts';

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
  readonly lastShapeTool: ShapeKind;
  readonly penColor: string;
  readonly highlighterColor: string;
  readonly toolSizes: ToolSizes;
  readonly showReferenceGrid: boolean;
  readonly pressureSensitivity: boolean;
  readonly strokeSmoothing: number;
  readonly confirmBeforeClear: boolean;
  readonly defaultNewPageBackground: NewPageBackgroundMode;

  readonly folders: readonly FolderDocument[];
  readonly pages: readonly PageDocument[];
  readonly activePageId: string;
  readonly strokes: readonly Stroke[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly isFocusMode: boolean;
  readonly focusSelection: InkFocusSelection | null;
  readonly selectedStrokeIds: readonly string[];
  readonly editingTextStrokeId: string | null;
  readonly selectedImageId: string | null;
  readonly isImageEditMode: boolean;

  setSelectedImageId: (imageId: string | null) => void;
  setImageEditMode: (editing: boolean) => void;
  importPageImage: (
    input: ImportPageImageInput,
    pageId?: string,
  ) => PageReferenceImage | null;
  updatePageImage: (
    imageId: string,
    patch: Partial<Pick<PageReferenceImage, 'x' | 'y' | 'width' | 'height' | 'opacity'>>,
    pageId?: string,
    persist?: boolean,
  ) => void;
  fitPageImage: (imageId: string, fillRatio?: number, pageId?: string) => void;
  removePageImage: (imageId: string, pageId?: string) => void;
  clearPageImages: (pageId?: string) => void;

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
  setPagePaperSize: (pageWidth: number, pageHeight: number, pageId?: string) => void;
  resetPreferencesToDefaults: () => void;

  setSelectedStrokeIds: (ids: readonly string[]) => void;
  clearSelectedStrokes: () => void;
  setEditingTextStrokeId: (strokeId: string | null) => void;

  commitStroke: (points: readonly StrokePoint[]) => void;
  commitStrokeObject: (stroke: Stroke, label?: string) => void;
  updateStrokesBatch: (nextStrokes: readonly Stroke[], label?: string) => void;
  duplicateStrokesByIds: (ids: readonly string[], offset?: number) => string[];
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
const repository: WorkspaceRepository = getSharedWorkspaceRepository();

let hydratePromise: Promise<void> | null = null;
let writeChain: Promise<void> = Promise.resolve();
let pendingWriteCount = 0;
let activeSwitchRequestId = 0;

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
      width: typeof window !== 'undefined' ? window.innerWidth : DEFAULT_CANONICAL_PAGE_WIDTH,
      height: typeof window !== 'undefined' ? window.innerHeight : DEFAULT_CANONICAL_PAGE_HEIGHT,
    },
    viewport: { scale: 1, offsetX: 0, offsetY: 0 },

    isWorkspaceManagerOpen: false,
    workspaceManagerTab: 'files',

    theme: 'light',
    activeTool: 'pen',
    lastShapeTool: 'rect',
    penColor: LIGHT_INK_PALETTE[0] ?? '#18181b',
    highlighterColor: HIGHLIGHTER_PALETTE[0] ?? '#fde047',
    toolSizes: { ...DEFAULT_TOOL_SIZES },
    showReferenceGrid: false,
    pressureSensitivity: true,
    strokeSmoothing: 0.5,
    confirmBeforeClear: true,
    defaultNewPageBackground: 'inherit',

    folders: [],
    pages: [],
    activePageId: '',
    strokes: [],
    canUndo: false,
    canRedo: false,
    isFocusMode: false,
    focusSelection: null,
    selectedStrokeIds: [],
    editingTextStrokeId: null,
    selectedImageId: null,
    isImageEditMode: false,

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

          const curVw = get().viewportSize;
          const activeSize = resolveActivePageSize(
            workspace.pages,
            workspace.activePageId,
            curVw,
          );
          const initialViewport = computeFitPageViewport(
            activeSize.pageWidth,
            activeSize.pageHeight,
            curVw.width,
            curVw.height,
          );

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
            folders: workspace.folders,
            pages: workspace.pages,
            activePageId: workspace.activePageId,
            viewport: initialViewport,
            strokes: workspace.strokes,
            canUndo: historyManager.canUndo(workspace.activePageId),
            canRedo: historyManager.canRedo(workspace.activePageId),
          });
          useAiTraceStore
            .getState()
            .hydratePersistedSessions(workspace.traceSessions, workspace.activePageId);
        } catch (error: unknown) {
          const fallbackPage = createDefaultPage(0);
          const message =
            error instanceof Error
              ? error.message
              : '无法访问 IndexedDB，当前以临时内存模式运行';
          syncDocumentThemeClass('light');
          const curVw = get().viewportSize;
          const activeSize = resolvePageDimensions(fallbackPage, curVw);
          set({
            isHydrated: true,
            saveStatus: 'error',
            storageError: message,
            folders: [],
            pages: [fallbackPage],
            activePageId: fallbackPage.id,
            viewport: computeFitPageViewport(
              activeSize.pageWidth,
              activeSize.pageHeight,
              curVw.width,
              curVw.height,
            ),
            strokes: [],
          });
          useAiTraceStore.getState().syncActivePage(fallbackPage.id);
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
      const { pageWidth, pageHeight } = resolveActivePageSize(
        state.pages,
        state.activePageId,
        viewportSize,
      );
      const prevFit = computeFitPageViewport(pageWidth, pageHeight, prev.width, prev.height);
      const wasAtFit =
        Math.abs(state.viewport.scale - prevFit.scale) < 1e-3 &&
        Math.abs(state.viewport.offsetX - prevFit.offsetX) < 1.5 &&
        Math.abs(state.viewport.offsetY - prevFit.offsetY) < 1.5;

      const nextViewport = wasAtFit
        ? computeFitPageViewport(pageWidth, pageHeight, viewportSize.width, viewportSize.height)
        : clampViewport(
            state.viewport,
            pageWidth,
            pageHeight,
            viewportSize.width,
            viewportSize.height,
          );
      set({ viewportSize, viewport: nextViewport });
    },

    setViewport: (next) => {
      const state = get();
      const { pageWidth, pageHeight } = resolveActivePageSize(
        state.pages,
        state.activePageId,
        state.viewportSize,
      );
      set({
        viewport: clampViewport(
          next,
          pageWidth,
          pageHeight,
          state.viewportSize.width,
          state.viewportSize.height,
        ),
      });
    },

    zoomAtScreenPoint: (targetScale, anchorX, anchorY) => {
      const state = get();
      const { viewport, viewportSize } = state;
      const { pageWidth, pageHeight } = resolveActivePageSize(
        state.pages,
        state.activePageId,
        viewportSize,
      );
      const resolvedAnchorX = anchorX ?? viewportSize.width / 2;
      const resolvedAnchorY = anchorY ?? viewportSize.height / 2;
      set({
        viewport: zoomAtPoint(
          viewport,
          targetScale,
          resolvedAnchorX,
          resolvedAnchorY,
          pageWidth,
          pageHeight,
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
      const state = get();
      const { viewport, viewportSize } = state;
      const { pageWidth, pageHeight } = resolveActivePageSize(
        state.pages,
        state.activePageId,
        viewportSize,
      );
      set({
        viewport: panViewport(
          viewport,
          deltaScreenX,
          deltaScreenY,
          pageWidth,
          pageHeight,
          viewportSize.width,
          viewportSize.height,
        ),
      });
    },

    resetViewport: () => {
      const state = get();
      const { pageWidth, pageHeight } = resolveActivePageSize(
        state.pages,
        state.activePageId,
        state.viewportSize,
      );
      set({
        viewport: computeFitPageViewport(
          pageWidth,
          pageHeight,
          state.viewportSize.width,
          state.viewportSize.height,
        ),
      });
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
      set((state) => ({
        activeTool,
        lastShapeTool: isShapeTool(activeTool) ? activeTool : state.lastShapeTool,
        isFocusMode: false,
        focusSelection: null,
        editingTextStrokeId: null,
        ...(activeTool !== 'select' ? { selectedStrokeIds: [], isImageEditMode: false } : {}),
      }));
      persistPreferences();
    },

    setFocusMode: (enabled) =>
      set((state) => ({
        isFocusMode: enabled,
        ...(enabled
          ? { isImageEditMode: false, selectedStrokeIds: [], editingTextStrokeId: null }
          : {}),
        ...(enabled ? {} : state.focusSelection ? {} : {}),
      })),

    toggleFocusMode: () =>
      set((state) => ({
        isFocusMode: !state.isFocusMode,
        focusSelection: null,
        selectedStrokeIds: [],
        editingTextStrokeId: null,
        isImageEditMode: false,
      })),

    setFocusSelection: (focusSelection) => set({ focusSelection }),

    clearFocusSelection: () => set({ focusSelection: null }),

    setSelectedStrokeIds: (selectedStrokeIds) => set({ selectedStrokeIds: [...selectedStrokeIds] }),

    clearSelectedStrokes: () => set({ selectedStrokeIds: [] }),

    setEditingTextStrokeId: (editingTextStrokeId) => set({ editingTextStrokeId }),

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
      const sizeKey: keyof ToolSizes =
        tool === 'highlighter' || tool === 'eraser'
          ? tool
          : isShapeTool(tool)
            ? 'shape'
            : 'pen';
      const limits = TOOL_SIZE_LIMITS[sizeKey];
      const clamped = Math.max(limits.min, Math.min(limits.max, size));
      set((state) => ({
        toolSizes: {
          ...state.toolSizes,
          [sizeKey]: clamped,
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
      const clamped = Math.max(
        STROKE_SMOOTHING_LIMITS.min,
        Math.min(STROKE_SMOOTHING_LIMITS.max, strokeSmoothing),
      );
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

    setPagePaperSize: (pageWidth, pageHeight, pageId) => {
      const state = get();
      const targetId = pageId ?? state.activePageId;
      const targetPage = state.pages.find((p) => p.id === targetId);
      if (!targetPage) return;
      const w = Math.max(320, Math.round(pageWidth));
      const h = Math.max(320, Math.round(pageHeight));
      const updated: PageDocument = {
        ...targetPage,
        pageWidth: w,
        pageHeight: h,
        updatedAt: Date.now(),
      };
      set({
        pages: state.pages.map((p) => (p.id === targetId ? updated : p)),
        ...(targetId === state.activePageId
          ? {
              viewport: computeFitPageViewport(
                w,
                h,
                state.viewportSize.width,
                state.viewportSize.height,
              ),
            }
          : {}),
      });
      void enqueueWrite(() => repository.savePage(updated));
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
      });
      persistPreferences();
    },

    ...createCanvasStrokeActions(set, get, {
      historyManager,
      persistDelta,
    }),

    ...createCanvasImageActions(set, get, {
      repository,
      enqueueWrite,
    }),

    ...createCanvasWorkspaceActions(set, get, {
      repository,
      historyManager,
      enqueueWrite,
      getWriteChain: () => writeChain,
      persistPreferences,
      nextSwitchRequestId: () => {
        activeSwitchRequestId += 1;
        return activeSwitchRequestId;
      },
      isCurrentSwitchRequest: (id) => id === activeSwitchRequestId,
    }),
  };
});
