import type { StoreApi } from 'zustand';
import {
  DEFAULT_IMAGE_OPACITY,
  clampImageRectToPage,
  computeFittedImageRect,
  resolvePageDimensions,
  type PageDocument,
  type PageReferenceImage,
} from '../core/canvas/index.ts';
import type { WorkspaceRepository } from '../core/storage/index.ts';
import type { CanvasStoreState } from './useCanvasStore.ts';

type SetCanvasState = StoreApi<CanvasStoreState>['setState'];
type GetCanvasState = StoreApi<CanvasStoreState>['getState'];

export interface ImportPageImageInput {
  readonly dataUrl: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly name?: string;
  readonly opacity?: number;
}

export interface CanvasImageDeps {
  readonly repository: WorkspaceRepository;
  readonly enqueueWrite: (task: () => Promise<void>) => Promise<void>;
}

export function createCanvasImageActions(
  set: SetCanvasState,
  get: GetCanvasState,
  deps: CanvasImageDeps,
): Pick<
  CanvasStoreState,
  | 'setSelectedImageId'
  | 'setImageEditMode'
  | 'importPageImage'
  | 'updatePageImage'
  | 'fitPageImage'
  | 'removePageImage'
  | 'clearPageImages'
> {
  const { repository, enqueueWrite } = deps;

  const updatePageRecord = (
    pageId: string,
    updater: (page: PageDocument) => PageDocument,
    extraState?: Partial<CanvasStoreState>,
  ): void => {
    const state = get();
    const target = state.pages.find((p) => p.id === pageId);
    if (!target) return;

    const updatedPage = updater(target);
    set({
      pages: state.pages.map((p) => (p.id === pageId ? updatedPage : p)),
      ...extraState,
    });

    void enqueueWrite(() => repository.savePage(updatedPage));
  };

  return {
    setSelectedImageId: (selectedImageId) => set({ selectedImageId }),

    setImageEditMode: (isImageEditMode) =>
      set((state) => {
        if (!isImageEditMode) {
          return { isImageEditMode: false };
        }
        const activePage = state.pages.find((p) => p.id === state.activePageId);
        const imgs = activePage?.referenceImages ?? [];
        const fallbackId =
          state.selectedImageId && imgs.some((img) => img.id === state.selectedImageId)
            ? state.selectedImageId
            : (imgs[imgs.length - 1]?.id ?? null);
        return {
          isImageEditMode: imgs.length > 0,
          selectedImageId: fallbackId,
          isFocusMode: false,
          focusSelection: null,
        };
      }),

    importPageImage: (input, pageId) => {
      const state = get();
      const targetId = pageId ?? state.activePageId;
      const targetPage = state.pages.find((p) => p.id === targetId);
      if (!targetPage) return null;

      const dims = resolvePageDimensions(targetPage, state.viewportSize);
      const existing = targetPage.referenceImages ?? [];
      const placed = computeFittedImageRect(
        input.naturalWidth,
        input.naturalHeight,
        dims.pageWidth,
        dims.pageHeight,
        0.84,
        existing.length,
      );

      const newImage: PageReferenceImage = {
        id: crypto.randomUUID(),
        dataUrl: input.dataUrl,
        naturalWidth: input.naturalWidth,
        naturalHeight: input.naturalHeight,
        x: placed.x,
        y: placed.y,
        width: placed.width,
        height: placed.height,
        opacity:
          typeof input.opacity === 'number'
            ? Math.max(0.05, Math.min(1, input.opacity))
            : DEFAULT_IMAGE_OPACITY,
        ...(input.name ? { name: input.name } : {}),
        importedAt: Date.now(),
      };

      updatePageRecord(
        targetId,
        (page) => ({
          ...page,
          referenceImages: [...(page.referenceImages ?? []), newImage],
          updatedAt: Date.now(),
        }),
        targetId === state.activePageId ? { selectedImageId: newImage.id } : undefined,
      );

      return newImage;
    },

    updatePageImage: (imageId, patch, pageId, persist = true) => {
      const state = get();
      const targetId = pageId ?? state.activePageId;
      const targetPage = state.pages.find((p) => p.id === targetId);
      if (!targetPage) return;

      const imgs = targetPage.referenceImages ?? [];
      const existing = imgs.find((img) => img.id === imageId);
      if (!existing) return;

      const dims = resolvePageDimensions(targetPage, state.viewportSize);
      const nextRect = clampImageRectToPage(
        {
          x: patch.x ?? existing.x,
          y: patch.y ?? existing.y,
          width: patch.width ?? existing.width,
          height: patch.height ?? existing.height,
        },
        dims.pageWidth,
        dims.pageHeight,
      );
      const nextOpacity =
        patch.opacity !== undefined
          ? Math.max(0.05, Math.min(1, patch.opacity))
          : existing.opacity;

      const updatedImage: PageReferenceImage = {
        ...existing,
        x: nextRect.x,
        y: nextRect.y,
        width: nextRect.width,
        height: nextRect.height,
        opacity: nextOpacity,
      };

      const updatedPage: PageDocument = {
        ...targetPage,
        referenceImages: imgs.map((img) => (img.id === imageId ? updatedImage : img)),
        updatedAt: Date.now(),
      };

      set({
        pages: state.pages.map((p) => (p.id === targetId ? updatedPage : p)),
      });

      if (persist) {
        void enqueueWrite(() => repository.savePage(updatedPage));
      }
    },

    fitPageImage: (imageId, fillRatio = 0.86, pageId) => {
      const state = get();
      const targetId = pageId ?? state.activePageId;
      const targetPage = state.pages.find((p) => p.id === targetId);
      if (!targetPage) return;

      const imgs = targetPage.referenceImages ?? [];
      const existing = imgs.find((img) => img.id === imageId);
      if (!existing) return;

      const dims = resolvePageDimensions(targetPage, state.viewportSize);
      const placed = computeFittedImageRect(
        existing.naturalWidth,
        existing.naturalHeight,
        dims.pageWidth,
        dims.pageHeight,
        fillRatio,
        0,
      );

      updatePageRecord(targetId, (page) => ({
        ...page,
        referenceImages: (page.referenceImages ?? []).map((img) =>
          img.id === imageId
            ? {
                ...img,
                x: placed.x,
                y: placed.y,
                width: placed.width,
                height: placed.height,
              }
            : img,
        ),
        updatedAt: Date.now(),
      }));
    },

    removePageImage: (imageId, pageId) => {
      const state = get();
      const targetId = pageId ?? state.activePageId;
      const targetPage = state.pages.find((p) => p.id === targetId);
      if (!targetPage) return;

      const remaining = (targetPage.referenceImages ?? []).filter(
        (img) => img.id !== imageId,
      );

      updatePageRecord(
        targetId,
        (page) => ({
          ...page,
          referenceImages: remaining,
          updatedAt: Date.now(),
        }),
        targetId === state.activePageId
          ? {
              selectedImageId:
                state.selectedImageId === imageId
                  ? (remaining[remaining.length - 1]?.id ?? null)
                  : state.selectedImageId,
              ...(remaining.length === 0 ? { isImageEditMode: false } : {}),
            }
          : undefined,
      );
    },

    clearPageImages: (pageId) => {
      const state = get();
      const targetId = pageId ?? state.activePageId;
      updatePageRecord(
        targetId,
        (page) => ({
          ...page,
          referenceImages: [],
          updatedAt: Date.now(),
        }),
        targetId === state.activePageId
          ? { selectedImageId: null, isImageEditMode: false }
          : undefined,
      );
    },
  };
}
