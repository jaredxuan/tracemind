import type { StoreApi } from 'zustand';
import {
  DEFAULT_CANONICAL_PAGE_HEIGHT,
  DEFAULT_CANONICAL_PAGE_WIDTH,
  HistoryManager,
  computeFitPageViewport,
  resolvePageDimensions,
  type FolderDocument,
  type PageDocument,
  type PaperBackground,
  type Stroke,
} from '../core/canvas/index.ts';
import { buildSocraticDemoPreset } from '../core/demo/index.ts';
import {
  createDefaultFolder,
  createDefaultPage,
  type WorkspaceRepository,
} from '../core/storage/index.ts';
import {
  buildPreferencesSnapshot,
  resolveCreatePageDimensions,
} from './canvasStoreHelpers.ts';
import { useAiTraceStore } from './useAiTraceStore.ts';
import type { CanvasStoreState } from './useCanvasStore.ts';

type SetCanvasState = StoreApi<CanvasStoreState>['setState'];
type GetCanvasState = StoreApi<CanvasStoreState>['getState'];

export interface CanvasWorkspaceDeps {
  readonly repository: WorkspaceRepository;
  readonly historyManager: HistoryManager;
  readonly enqueueWrite: (task: () => Promise<void>) => Promise<void>;
  readonly getWriteChain: () => Promise<void>;
  readonly persistPreferences: () => void;
  readonly nextSwitchRequestId: () => number;
  readonly isCurrentSwitchRequest: (id: number) => boolean;
}

export function createCanvasWorkspaceActions(
  set: SetCanvasState,
  get: GetCanvasState,
  deps: CanvasWorkspaceDeps,
): Pick<
  CanvasStoreState,
  | 'createFolder'
  | 'renameFolder'
  | 'toggleFolderExpanded'
  | 'deleteFolder'
  | 'movePageToFolder'
  | 'createPage'
  | 'launchInteractiveDemoPage'
  | 'duplicatePage'
  | 'switchPage'
  | 'renamePage'
  | 'deletePage'
  | 'importWorkspacePages'
  | 'loadPageStrokesSnapshot'
  | 'loadAllPagesStrokesForPreview'
> {
  const {
    repository,
    historyManager,
    enqueueWrite,
    getWriteChain,
    persistPreferences,
    nextSwitchRequestId,
    isCurrentSwitchRequest,
  } = deps;

  return {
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

      const dims = resolveCreatePageDimensions(options, currentPage);
      const newPage: PageDocument = createDefaultPage(
        nextOrder,
        resolvedTitle,
        resolvedBackground,
        resolvedFolderId,
        dims.pageWidth,
        dims.pageHeight,
      );

      set({
        pages: [...state.pages, newPage],
        activePageId: newPage.id,
        viewport: computeFitPageViewport(
          dims.pageWidth,
          dims.pageHeight,
          state.viewportSize.width,
          state.viewportSize.height,
        ),
        strokes: [],
        canUndo: false,
        canRedo: false,
        focusSelection: null,
        selectedImageId: null,
        isImageEditMode: false,
      });
      useAiTraceStore.getState().syncActivePage(newPage.id);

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
      const demoWidth = DEFAULT_CANONICAL_PAGE_WIDTH;
      const demoHeight = DEFAULT_CANONICAL_PAGE_HEIGHT;
      const pageId = createDefaultPage(
        maxOrder + 1,
        `v1.1 演示 · 几何辅助线${suffix}`,
        'dots',
        null,
        demoWidth,
        demoHeight,
      ).id;

      const scenario = buildSocraticDemoPreset(
        pageId,
        demoWidth,
        demoHeight,
        now,
      );

      const newPage: PageDocument = {
        id: pageId,
        title: `v1.1 演示 · 几何辅助线${suffix}`,
        order: maxOrder + 1,
        background: scenario.paperBackground,
        folderId: null,
        pageWidth: demoWidth,
        pageHeight: demoHeight,
        createdAt: now,
        updatedAt: now,
      };

      set({
        pages: [...state.pages, newPage],
        activePageId: newPage.id,
        viewport: computeFitPageViewport(
          demoWidth,
          demoHeight,
          state.viewportSize.width,
          state.viewportSize.height,
        ),
        strokes: [...scenario.baselineStrokes],
        canUndo: false,
        canRedo: false,
        isFocusMode: false,
        focusSelection: null,
      });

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

      await getWriteChain();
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
      nextSwitchRequestId();

      const maxOrder = latestState.pages.reduce(
        (max, page) => Math.max(max, page.order),
        -1,
      );
      const now = Date.now();
      const dupSize = resolvePageDimensions(sourcePage, latestState.viewportSize);
      const duplicatedPage: PageDocument = {
        ...createDefaultPage(
          maxOrder + 1,
          `${sourcePage.title} (副本)`,
          sourcePage.background,
          sourcePage.folderId ?? null,
          dupSize.pageWidth,
          dupSize.pageHeight,
        ),
        ...(sourcePage.referenceImages && sourcePage.referenceImages.length > 0
          ? {
              referenceImages: sourcePage.referenceImages.map((img) => ({
                ...img,
                id: crypto.randomUUID(),
              })),
            }
          : {}),
      };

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

      set({
        pages: [...latestState.pages, duplicatedPage],
        activePageId: duplicatedPage.id,
        viewport: computeFitPageViewport(
          dupSize.pageWidth,
          dupSize.pageHeight,
          latestState.viewportSize.width,
          latestState.viewportSize.height,
        ),
        isLoadingPage: false,
        strokes: clonedStrokes,
        canUndo: historyManager.canUndo(duplicatedPage.id),
        canRedo: historyManager.canRedo(duplicatedPage.id),
      });
      useAiTraceStore.getState().syncActivePage(duplicatedPage.id);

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
      const targetPage = state.pages.find((page) => page.id === pageId);
      if (!targetPage) {
        return;
      }

      const targetSize = resolvePageDimensions(targetPage, state.viewportSize);
      const requestId = nextSwitchRequestId();
      set({
        activePageId: pageId,
        viewport: computeFitPageViewport(
          targetSize.pageWidth,
          targetSize.pageHeight,
          state.viewportSize.width,
          state.viewportSize.height,
        ),
        isLoadingPage: true,
        strokes: [],
        canUndo: historyManager.canUndo(pageId),
        canRedo: historyManager.canRedo(pageId),
        focusSelection: null,
        selectedStrokeIds: [],
        editingTextStrokeId: null,
        selectedImageId: null,
        isImageEditMode: false,
      });
      useAiTraceStore.getState().syncActivePage(pageId);

      persistPreferences();

      try {
        await getWriteChain();
        const pageStrokes = await repository.loadPageStrokes(pageId);
        if (!isCurrentSwitchRequest(requestId)) {
          return;
        }
        set({
          strokes: pageStrokes,
          isLoadingPage: false,
          canUndo: historyManager.canUndo(pageId),
          canRedo: historyManager.canRedo(pageId),
        });
      } catch (error: unknown) {
        if (!isCurrentSwitchRequest(requestId)) {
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

      const nextPageObj = remaining[fallbackIndex] ?? remaining[0]!;
      const nextSize = resolvePageDimensions(nextPageObj, state.viewportSize);

      set({
        pages: remaining,
        activePageId: nextActiveId,
        ...(needSwitch
          ? {
              viewport: computeFitPageViewport(
                nextSize.pageWidth,
                nextSize.pageHeight,
                state.viewportSize.width,
                state.viewportSize.height,
              ),
              strokes: [],
              isLoadingPage: true,
            }
          : {}),
        canUndo: historyManager.canUndo(nextActiveId),
        canRedo: historyManager.canRedo(nextActiveId),
      });
      useAiTraceStore.getState().removePageData(pageId, nextActiveId);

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
      await getWriteChain();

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

      const firstSize = resolvePageDimensions(firstImported.page, state.viewportSize);
      set({
        folders: nextFolders,
        pages: nextPages,
        activePageId: firstImported.page.id,
        viewport: computeFitPageViewport(
          firstSize.pageWidth,
          firstSize.pageHeight,
          state.viewportSize.width,
          state.viewportSize.height,
        ),
        strokes: [...firstImported.strokes],
        canUndo: historyManager.canUndo(firstImported.page.id),
        canRedo: historyManager.canRedo(firstImported.page.id),
      });
      useAiTraceStore.getState().syncActivePage(firstImported.page.id);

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
        await getWriteChain();
        return await repository.loadPageStrokes(pageId);
      } catch {
        return [];
      }
    },

    loadAllPagesStrokesForPreview: async () => {
      try {
        await getWriteChain();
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
}
