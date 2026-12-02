import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import {
  renderCommittedStrokes,
  type PageReferenceImage,
  type PaperBackground,
  type Stroke,
  type StrokePoint,
  type StrokeStyle,
  type ThemeMode,
  type ViewportState,
} from '../core/canvas/index.ts';
import {
  applyPageCanvasTransform,
  renderBackgroundSheetLayer,
  renderLiveOverlayLayer,
  syncCanvasResolution,
} from '../components/canvasViewportHelpers.ts';
import type { LiveOverlaySnapshot } from './useCanvasObjectInteractions.ts';

export interface UseCanvasLayersOptions {
  readonly containerRef: MutableRefObject<HTMLDivElement | null>;
  readonly bgCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  readonly committedCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  readonly liveCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  readonly viewport: ViewportState;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly theme: ThemeMode;
  readonly paperBackground: PaperBackground;
  readonly referenceImages: readonly PageReferenceImage[] | undefined;
  readonly decodedCacheRef: MutableRefObject<Map<string, HTMLImageElement>>;
  readonly showReferenceGrid: boolean;
  readonly strokes: readonly Stroke[];
  readonly activeStrokeStyle: StrokeStyle;
  readonly editingTextId: string | null;
  readonly erasedInGestureRef: MutableRefObject<Set<string>>;
  readonly previewOverridesRef: MutableRefObject<ReadonlyMap<string, Stroke> | null>;
  readonly getStrokePoints: () => readonly StrokePoint[];
  readonly getLiveOverlaySnapshot: () => LiveOverlaySnapshot;
  readonly setViewportSize: (size: { readonly width: number; readonly height: number }) => void;
}

/**
 * Coordinates the 3-layer HTMLCanvas stack (background/images, committed strokes, live stroke overlay),
 * DPR resolution syncing, ResizeObserver viewport sizing, and RAF-throttled live redraw scheduling.
 */
export function useCanvasLayers({
  containerRef,
  bgCanvasRef,
  committedCanvasRef,
  liveCanvasRef,
  viewport,
  pageWidth,
  pageHeight,
  theme,
  paperBackground,
  referenceImages,
  decodedCacheRef,
  showReferenceGrid,
  strokes,
  activeStrokeStyle,
  editingTextId,
  erasedInGestureRef,
  previewOverridesRef,
  getStrokePoints,
  getLiveOverlaySnapshot,
  setViewportSize,
}: UseCanvasLayersOptions) {
  const viewportSizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
    dpr: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1,
  });

  const pageSizeRef = useRef<{ width: number; height: number }>({
    width: pageWidth,
    height: pageHeight,
  });
  pageSizeRef.current = { width: pageWidth, height: pageHeight };

  const viewportRef = useRef<ViewportState>(viewport);
  viewportRef.current = viewport;

  const referenceImagesRef = useRef(referenceImages);
  referenceImagesRef.current = referenceImages;

  const rafIdRef = useRef<number | null>(null);
  const redrawBackgroundRef = useRef<() => void>(() => undefined);
  const redrawCommittedRef = useRef<() => void>(() => undefined);
  const clearLiveLayerRef = useRef<() => void>(() => undefined);
  const scheduleLiveRedrawRef = useRef<() => void>(() => undefined);

  const redrawBackground = useCallback(() => {
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const { width: sheetWPage, height: sheetHPage } = pageSizeRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;

    renderBackgroundSheetLayer({
      ctx,
      viewportWidth: width,
      viewportHeight: height,
      pageWidth: sheetWPage,
      pageHeight: sheetHPage,
      dpr,
      viewport: viewportRef.current,
      theme,
      paperBackground,
      referenceImages: referenceImagesRef.current,
      decodedCache: decodedCacheRef.current,
      showReferenceGrid,
    });
  }, [
    bgCanvasRef,
    decodedCacheRef,
    pageHeight,
    pageWidth,
    paperBackground,
    referenceImages,
    showReferenceGrid,
    theme,
    viewport,
  ]);

  const redrawCommitted = useCallback(() => {
    const canvas = committedCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const { width: sheetWPage, height: sheetHPage } = pageSizeRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;

    const overrides = previewOverridesRef.current;
    const renderedStrokes =
      overrides && overrides.size > 0
        ? strokes.map((s) => overrides.get(s.id) ?? s)
        : strokes;

    let hiddenIds: Set<string> | undefined;
    if (erasedInGestureRef.current.size > 0 || editingTextId) {
      hiddenIds = new Set(erasedInGestureRef.current);
      if (editingTextId) {
        hiddenIds.add(editingTextId);
      }
    }

    ctx.clearRect(0, 0, width, height);
    ctx.save();
    applyPageCanvasTransform(ctx, sheetWPage, sheetHPage, dpr, viewportRef.current);
    renderCommittedStrokes(
      ctx,
      sheetWPage,
      sheetHPage,
      renderedStrokes,
      theme,
      hiddenIds,
    );
    ctx.restore();
  }, [
    committedCanvasRef,
    editingTextId,
    erasedInGestureRef,
    pageHeight,
    pageWidth,
    previewOverridesRef,
    strokes,
    theme,
    viewport,
  ]);

  const clearLiveLayer = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
  }, [liveCanvasRef]);

  const scheduleLiveRedraw = useCallback(() => {
    if (rafIdRef.current !== null) {
      return;
    }
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      const canvas = liveCanvasRef.current;
      if (!canvas) return;
      const { width, height, dpr } = viewportSizeRef.current;
      const { width: sheetWPage, height: sheetHPage } = pageSizeRef.current;
      const ctx = syncCanvasResolution(canvas, width, height, dpr);
      if (!ctx) return;

      const overlaySnap = getLiveOverlaySnapshot();
      renderLiveOverlayLayer({
        ctx,
        viewportWidth: width,
        viewportHeight: height,
        pageWidth: sheetWPage,
        pageHeight: sheetHPage,
        dpr,
        viewport: viewportRef.current,
        theme,
        strokePoints: getStrokePoints(),
        strokeStyle: activeStrokeStyle,
        liveShape: overlaySnap.liveShape,
        liveShapeStyle: overlaySnap.liveShapeStyle,
        marqueeBox: overlaySnap.marqueeBox,
      });
    });
  }, [activeStrokeStyle, getLiveOverlaySnapshot, getStrokePoints, liveCanvasRef, theme]);

  redrawBackgroundRef.current = redrawBackground;
  redrawCommittedRef.current = redrawCommitted;
  clearLiveLayerRef.current = clearLiveLayer;
  scheduleLiveRedrawRef.current = scheduleLiveRedraw;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleResize = () => {
      const rect = container.getBoundingClientRect();
      viewportSizeRef.current = {
        width: rect.width,
        height: rect.height,
        dpr: Math.min(window.devicePixelRatio || 1, 3),
      };
      setViewportSize({
        width: Math.max(1, Math.round(rect.width)),
        height: Math.max(1, Math.round(rect.height)),
      });
      redrawBackgroundRef.current();
      redrawCommittedRef.current();
      clearLiveLayerRef.current();
    };

    handleResize();

    const observer = new ResizeObserver(handleResize);
    observer.observe(container);
    window.addEventListener('resize', handleResize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [containerRef, setViewportSize]);

  useEffect(() => {
    redrawBackground();
  }, [redrawBackground]);

  useEffect(() => {
    redrawCommitted();
  }, [redrawCommitted]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  return {
    pageSizeRef,
    redrawBackgroundRef,
    redrawCommittedRef,
    scheduleLiveRedrawRef,
    redrawCommitted,
    clearLiveLayer,
    scheduleLiveRedraw,
  };
}
