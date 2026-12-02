import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
  StrokeInputProcessor,
  computePageEraserRadius,
  extractPointerSamples,
  findHitStrokeIds,
  renderCommittedStrokes,
  screenToPage,
  type Point,
  type StrokeStyle,
  type ViewportState,
} from '../core/canvas/index.ts';
import { analyzeInkFocusLasso, buildInkFocusPrompt } from '../core/vision/index.ts';
import { useCanvasKeyboard } from '../hooks/useCanvasKeyboard.ts';
import { useCanvasObjectInteractions } from '../hooks/useCanvasObjectInteractions.ts';
import { useCanvasTouchGestures } from '../hooks/useCanvasTouchGestures.ts';
import { useCanvasWheelZoom } from '../hooks/useCanvasWheelZoom.ts';
import { usePageImageImport } from '../hooks/usePageImageImport.ts';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { CanvasCursorOverlay } from './CanvasCursorOverlay.tsx';
import { CanvasSelectionOverlay } from './CanvasSelectionOverlay.tsx';
import { CanvasTextEditor } from './CanvasTextEditor.tsx';
import { InkFocusOverlay } from './InkFocusOverlay.tsx';
import { PageImageOverlay } from './PageImageOverlay.tsx';
import {
  applyPageCanvasTransform,
  renderBackgroundSheetLayer,
  renderLiveOverlayLayer,
  syncCanvasResolution,
  type CursorPreview,
} from './canvasViewportHelpers.ts';

export function CanvasViewport() {
  const theme = useCanvasStore((s) => s.theme);
  const activeTool = useCanvasStore((s) => s.activeTool);
  const penColor = useCanvasStore((s) => s.penColor);
  const highlighterColor = useCanvasStore((s) => s.highlighterColor);
  const toolSizes = useCanvasStore((s) => s.toolSizes);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const strokes = useCanvasStore((s) => s.strokes);
  const showReferenceGrid = useCanvasStore((s) => s.showReferenceGrid);
  const pressureSensitivity = useCanvasStore((s) => s.pressureSensitivity);
  const strokeSmoothing = useCanvasStore((s) => s.strokeSmoothing);
  const viewport = useCanvasStore((s) => s.viewport);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const isFocusMode = useCanvasStore((s) => s.isFocusMode);
  const focusSelection = useCanvasStore((s) => s.focusSelection);
  const selectedStrokeIds = useCanvasStore((s) => s.selectedStrokeIds);
  const selectedImageId = useCanvasStore((s) => s.selectedImageId);
  const isImageEditMode = useCanvasStore((s) => s.isImageEditMode);

  const commitStroke = useCanvasStore((s) => s.commitStroke);
  const commitStrokeObject = useCanvasStore((s) => s.commitStrokeObject);
  const updateStrokesBatch = useCanvasStore((s) => s.updateStrokesBatch);
  const duplicateStrokesByIds = useCanvasStore((s) => s.duplicateStrokesByIds);
  const eraseStrokesByIds = useCanvasStore((s) => s.eraseStrokesByIds);
  const clearSelectedStrokes = useCanvasStore((s) => s.clearSelectedStrokes);
  const setViewportSize = useCanvasStore((s) => s.setViewportSize);
  const panByDelta = useCanvasStore((s) => s.panByDelta);
  const setFocusMode = useCanvasStore((s) => s.setFocusMode);
  const setFocusSelection = useCanvasStore((s) => s.setFocusSelection);
  const clearFocusSelection = useCanvasStore((s) => s.clearFocusSelection);
  const setImageEditMode = useCanvasStore((s) => s.setImageEditMode);
  const importPageImage = useCanvasStore((s) => s.importPageImage);
  const updatePageImage = useCanvasStore((s) => s.updatePageImage);
  const fitPageImage = useCanvasStore((s) => s.fitPageImage);
  const removePageImage = useCanvasStore((s) => s.removePageImage);

  const runScan = useAiTraceStore((s) => s.runScan);

  const activePage = useMemo(
    () => pages.find((page) => page.id === activePageId),
    [pages, activePageId],
  );
  const paperBackground = activePage?.background ?? 'dots';
  const referenceImages = activePage?.referenceImages;
  const referenceImagesRef = useRef(referenceImages);
  referenceImagesRef.current = referenceImages;
  const { pageWidth, pageHeight } = useMemo(
    () => resolveActivePageSize(pages, activePageId, viewportSize),
    [pages, activePageId, viewportSize],
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const committedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const redrawBackgroundRef = useRef<() => void>(() => undefined);

  const {
    decodedCacheRef,
    isDragOverImage,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  } = usePageImageImport({
    referenceImages,
    importPageImage,
    onImagesReady: () => redrawBackgroundRef.current(),
  });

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

  const processorRef = useRef<StrokeInputProcessor>(new StrokeInputProcessor());
  const activePointerIdRef = useRef<number | null>(null);
  const activePointerKindRef = useRef<string | null>(null);
  const rafIdRef = useRef<number | null>(null);

  // Eraser drag session state (kept in refs for zero-lag sweeps, committed once on pointerup)
  const erasedInGestureRef = useRef<Set<string>>(new Set());
  const lastEraserPointRef = useRef<Point | null>(null);

  // Temporary Ink-as-Prompt focus lasso state (never persisted to IndexedDB)
  const isFocusDragRef = useRef(false);
  const focusPointsRef = useRef<Point[]>([]);
  const [focusDraftPoints, setFocusDraftPoints] = useState<Point[]>([]);

  const {
    isSpacePressed,
    isSpacePressedRef,
    qHotkeyRef,
    restoreFocusAfterDragRef,
  } = useCanvasKeyboard({ isFocusDragRef });

  const [cursor, setCursor] = useState<CursorPreview>({
    x: 0,
    y: 0,
    visible: false,
    pointerType: 'mouse',
  });

  const redrawCommittedRef = useRef<() => void>(() => undefined);
  const clearLiveLayerRef = useRef<() => void>(() => undefined);
  const scheduleLiveRedrawRef = useRef<() => void>(() => undefined);

  const activeStrokeStyle = useMemo<StrokeStyle>(() => {
    const tool = activeTool === 'highlighter' ? 'highlighter' : 'pen';
    return {
      tool,
      color: tool === 'highlighter' ? highlighterColor : penColor,
      size: toolSizes[tool],
      opacity: PEN_HIGHLIGHTER_DEFAULT_OPACITY[tool],
    };
  }, [activeTool, highlighterColor, penColor, toolSizes]);

  const activeStrokeStyleRef = useRef(activeStrokeStyle);
  activeStrokeStyleRef.current = activeStrokeStyle;

  const objectInteractions = useCanvasObjectInteractions({
    activePageId,
    strokes,
    referenceImages,
    penColor,
    penSize: toolSizes.pen,
    shapeSize: toolSizes.shape ?? toolSizes.pen,
    viewport,
    getStrokePoints: useCallback(() => processorRef.current.getPoints(), []),
    getActiveStrokeStyle: useCallback(() => activeStrokeStyleRef.current, []),
    onScheduleLiveRedraw: useCallback(() => scheduleLiveRedrawRef.current(), []),
    onRedrawCommitted: useCallback(() => redrawCommittedRef.current(), []),
  });

  const redrawBackground = useCallback(() => {
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const { width: sheetWPage, height: sheetHPage } = pageSizeRef.current;
    const vp = viewportRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;

    renderBackgroundSheetLayer({
      ctx,
      viewportWidth: width,
      viewportHeight: height,
      pageWidth: sheetWPage,
      pageHeight: sheetHPage,
      dpr,
      viewport: vp,
      theme,
      paperBackground,
      referenceImages: referenceImagesRef.current,
      decodedCache: decodedCacheRef.current,
      showReferenceGrid,
    });
  }, [decodedCacheRef, pageHeight, pageWidth, paperBackground, referenceImages, showReferenceGrid, theme, viewport]);

  const editingTextId = objectInteractions.textDraft?.strokeId ?? null;

  const redrawCommitted = useCallback(() => {
    const canvas = committedCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const { width: sheetWPage, height: sheetHPage } = pageSizeRef.current;
    const vp = viewportRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;

    const overrides = objectInteractions.previewOverridesRef.current;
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
    applyPageCanvasTransform(ctx, sheetWPage, sheetHPage, dpr, vp);
    renderCommittedStrokes(
      ctx,
      sheetWPage,
      sheetHPage,
      renderedStrokes,
      theme,
      hiddenIds,
    );
    ctx.restore();
  }, [editingTextId, objectInteractions.previewOverridesRef, pageHeight, pageWidth, strokes, theme, viewport]);

  const clearLiveLayer = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
  }, []);

  redrawBackgroundRef.current = redrawBackground;
  redrawCommittedRef.current = redrawCommitted;
  clearLiveLayerRef.current = clearLiveLayer;

  useEffect(() => {
    processorRef.current.updateOptions({
      minDistance: Math.min(1.5, 1.5 / viewport.scale),
      pressureSensitivity,
      penPressureSmoothing: strokeSmoothing,
      velocityPressureSmoothing: Math.max(0.15, Math.min(0.85, 0.85 - strokeSmoothing * 0.5)),
    });
  }, [pressureSensitivity, strokeSmoothing, viewport.scale]);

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

      const overlaySnap = objectInteractions.getLiveOverlaySnapshot();
      renderLiveOverlayLayer({
        ctx,
        viewportWidth: width,
        viewportHeight: height,
        pageWidth: sheetWPage,
        pageHeight: sheetHPage,
        dpr,
        viewport: viewportRef.current,
        theme,
        strokePoints: processorRef.current.getPoints(),
        strokeStyle: activeStrokeStyle,
        liveShape: overlaySnap.liveShape,
        liveShapeStyle: overlaySnap.liveShapeStyle,
        marqueeBox: overlaySnap.marqueeBox,
      });
    });
  }, [activeStrokeStyle, objectInteractions, theme]);
  scheduleLiveRedrawRef.current = scheduleLiveRedraw;

  // Observe viewport resizing and DPR changes without re-subscribing on every stroke commit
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
  }, [setViewportSize]);

  useEffect(() => {
    redrawBackground();
  }, [redrawBackground]);

  useEffect(() => {
    redrawCommitted();
  }, [redrawCommitted]);

  // Cleanup any pending animation frame on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  useCanvasWheelZoom(containerRef);

  // Keyboard shortcuts are wired cleanly via useCanvasKeyboard above.

  const rollbackTrialGesture = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    activePointerIdRef.current = null;
    activePointerKindRef.current = null;
    isFocusDragRef.current = false;
    focusPointsRef.current = [];
    setFocusDraftPoints([]);
    objectInteractions.resetObjectGestures();
    processorRef.current.reset();
    clearLiveLayer();

    if (erasedInGestureRef.current.size > 0 || lastEraserPointRef.current !== null) {
      erasedInGestureRef.current = new Set();
      lastEraserPointRef.current = null;
      redrawCommitted();
    }
  }, [clearLiveLayer, objectInteractions, redrawCommitted]);

  const {
    activePanRef,
    isPanning,
    handleNavigationPointerDown,
    handleNavigationPointerMove,
    handleNavigationPointerEnd,
  } = useCanvasTouchGestures({
    containerRef,
    isSpacePressedRef,
    activePointerIdRef,
    onRollbackTrial: rollbackTrialGesture,
    onHideCursor: useCallback(() => setCursor((prev) => ({ ...prev, visible: false })), []),
    onPanByDelta: panByDelta,
  });

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    // Palm rejection: ignore stray touch events while a stylus stroke is active
    if (
      activePointerIdRef.current !== null &&
      activePointerKindRef.current === 'pen' &&
      event.pointerType === 'touch'
    ) {
      return;
    }

    if (handleNavigationPointerDown(x, y, event)) {
      return;
    }

    // Ignore secondary/context mouse clicks
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    if (activePointerIdRef.current !== null || activePanRef.current !== null) {
      return;
    }

    if (objectInteractions.blurActiveTextDraftIfOpen()) {
      return;
    }

    const vp = useCanvasStore.getState().viewport;
    const pagePt = screenToPage(x, y, vp);

    if (!useCanvasStore.getState().isFocusMode && activeTool === 'text') {
      objectInteractions.handleObjectPointerDown(pagePt, event);
      return;
    }

    activePointerIdRef.current = event.pointerId;
    activePointerKindRef.current = event.pointerType;

    try {
      container.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without an active pointer capture target
    }

    setCursor({
      x,
      y,
      visible: event.pointerType !== 'touch',
      pointerType: event.pointerType,
    });

    if (useCanvasStore.getState().isFocusMode) {
      clearFocusSelection();
      isFocusDragRef.current = true;
      focusPointsRef.current = [pagePt];
      setFocusDraftPoints([pagePt]);
      if (qHotkeyRef.current) {
        qHotkeyRef.current.drewDuringHold = true;
      }
      return;
    }

    if (objectInteractions.handleObjectPointerDown(pagePt, event)) {
      return;
    }

    if (activeTool === 'eraser') {
      erasedInGestureRef.current = new Set();
      lastEraserPointRef.current = pagePt;
      const radius = computePageEraserRadius(toolSizes.eraser, vp.scale);
      const hits = findHitStrokeIds(strokes, pagePt, pagePt, radius);
      if (hits.length > 0) {
        for (const id of hits) {
          erasedInGestureRef.current.add(id);
        }
        redrawCommitted();
      }
      return;
    }

    processorRef.current.start({
      x: pagePt.x,
      y: pagePt.y,
      pressure: event.pressure,
      pointerType: event.pointerType,
      t: event.timeStamp,
    });
    if (activeTool === 'pen' && event.pointerType !== 'touch') {
      objectInteractions.holdToShape.onStart(pagePt);
    }
    scheduleLiveRedraw();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const hoverX = event.clientX - rect.left;
    const hoverY = event.clientY - rect.top;

    if (handleNavigationPointerMove(hoverX, hoverY, event)) {
      return;
    }

    setCursor({
      x: hoverX,
      y: hoverY,
      visible: event.pointerType !== 'touch' && !isSpacePressedRef.current && !activePanRef.current,
      pointerType: event.pointerType,
    });

    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    const vp = useCanvasStore.getState().viewport;
    const hoverPagePt = screenToPage(hoverX, hoverY, vp);
    if (!isFocusDragRef.current && objectInteractions.handleObjectPointerMove(hoverPagePt, event)) {
      return;
    }

    const screenSamples = extractPointerSamples(event.nativeEvent, rect);

    if (isFocusDragRef.current) {
      const minStep = 4 / Math.max(0.5, vp.scale);
      let updated = false;
      for (const sample of screenSamples) {
        const pagePt = screenToPage(sample.x, sample.y, vp);
        const last = focusPointsRef.current[focusPointsRef.current.length - 1];
        if (!last || Math.hypot(pagePt.x - last.x, pagePt.y - last.y) >= minStep) {
          focusPointsRef.current.push(pagePt);
          updated = true;
        }
      }
      if (updated) {
        setFocusDraftPoints([...focusPointsRef.current]);
      }
      return;
    }

    if (activeTool === 'eraser') {
      const radius = computePageEraserRadius(toolSizes.eraser, vp.scale);
      let changed = false;
      for (const sample of screenSamples) {
        const pageSample = screenToPage(sample.x, sample.y, vp);
        const prev = lastEraserPointRef.current ?? pageSample;
        const hits = findHitStrokeIds(
          strokes,
          prev,
          pageSample,
          radius,
          erasedInGestureRef.current,
        );
        if (hits.length > 0) {
          for (const id of hits) {
            erasedInGestureRef.current.add(id);
          }
          changed = true;
        }
        lastEraserPointRef.current = pageSample;
      }

      if (changed) {
        redrawCommitted();
      }
      return;
    }

    let appended = false;
    let lastPageSample: Point | null = null;
    for (const sample of screenSamples) {
      const pageSample = screenToPage(sample.x, sample.y, vp);
      lastPageSample = pageSample;
      if (
        processorRef.current.push({
          ...sample,
          x: pageSample.x,
          y: pageSample.y,
        })
      ) {
        appended = true;
      }
    }

    if (appended) {
      scheduleLiveRedraw();
    }
    if (lastPageSample && activeTool === 'pen' && event.pointerType !== 'touch') {
      objectInteractions.holdToShape.onMove(lastPageSample);
    }
  };

  const finishActivePointer = (
    event: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const container = containerRef.current;

    if (handleNavigationPointerEnd(event)) {
      return;
    }

    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    if (container) {
      try {
        if (container.hasPointerCapture(event.pointerId)) {
          container.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore
      }
    }

    activePointerIdRef.current = null;
    activePointerKindRef.current = null;

    if (isFocusDragRef.current) {
      isFocusDragRef.current = false;
      const rect = container?.getBoundingClientRect();
      const vp = useCanvasStore.getState().viewport;
      if (rect) {
        const finalPt = screenToPage(event.clientX - rect.left, event.clientY - rect.top, vp);
        focusPointsRef.current.push(finalPt);
      }
      const capturedPoints = [...focusPointsRef.current];
      focusPointsRef.current = [];
      setFocusDraftPoints([]);

      if (restoreFocusAfterDragRef.current) {
        restoreFocusAfterDragRef.current = false;
        setFocusMode(false);
      }

      if (!cancelled && capturedPoints.length > 0) {
        const { width: sheetWPage, height: sheetHPage } = pageSizeRef.current;
        const selection = analyzeInkFocusLasso(capturedPoints, {
          canvasWidth: sheetWPage,
          canvasHeight: sheetHPage,
        });
        if (selection) {
          setFocusSelection(selection);
        }
      }
      return;
    }

    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    const rect = container?.getBoundingClientRect();
    const vp = useCanvasStore.getState().viewport;
    const finalPagePt = rect
      ? screenToPage(event.clientX - rect.left, event.clientY - rect.top, vp)
      : { x: 0, y: 0 };

    if (objectInteractions.handleObjectPointerUp(finalPagePt, cancelled, event)) {
      clearLiveLayer();
      return;
    }

    if (activeTool === 'eraser') {
      const erasedIds = [...erasedInGestureRef.current];
      erasedInGestureRef.current = new Set();
      lastEraserPointRef.current = null;

      if (!cancelled && erasedIds.length > 0) {
        eraseStrokesByIds(erasedIds);
      } else {
        redrawCommitted();
      }
      return;
    }

    const snappedHoldShape =
      activeTool === 'pen' ? objectInteractions.holdToShape.consumeSnappedStroke() : null;
    clearLiveLayer();

    if (cancelled || !container) {
      processorRef.current.reset();
      return;
    }

    if (snappedHoldShape) {
      processorRef.current.reset();
      commitStrokeObject(snappedHoldShape, 'Hold snap shape');
      return;
    }

    const finalPoints = processorRef.current.finish({
      x: finalPagePt.x,
      y: finalPagePt.y,
      pressure: event.pressure,
      pointerType: event.pointerType,
      t: event.timeStamp,
    });

    if (finalPoints.length > 0) {
      commitStroke(finalPoints);
    }
  };

  const handlePointerLeave = () => {
    if (activePointerIdRef.current === null && activePanRef.current === null) {
      setCursor((prev) => ({ ...prev, visible: false }));
    }
  };

  const handleFocusAction = (mode: 'socratic' | 'standard') => {
    if (!focusSelection) return;
    const prompt = buildInkFocusPrompt({
      gridRangeLabel: focusSelection.gridRangeLabel,
      bounds: focusSelection.bounds,
      guidanceMode: mode,
    });
    const highlight = {
      bounds: focusSelection.bounds,
      gridRangeLabel: focusSelection.gridRangeLabel,
    };

    clearFocusSelection();
    setFocusMode(false);

    void runScan({
      pageId: activePageId,
      strokes,
      referenceImages: referenceImages ?? [],
      width: pageWidth,
      height: pageHeight,
      theme,
      userPromptOverride: prompt,
      guidanceModeOverride: mode,
      focusHighlight: highlight,
    });
  };

  const selectedStrokes = useMemo(() => {
    if (selectedStrokeIds.length === 0) return [];
    const idSet = new Set(selectedStrokeIds);
    return objectInteractions.effectiveStrokes.filter((s) => idSet.has(s.id));
  }, [objectInteractions.effectiveStrokes, selectedStrokeIds]);

  const editableImage =
    isImageEditMode && referenceImages && referenceImages.length > 0
      ? (referenceImages.find((img) => img.id === selectedImageId) ??
        referenceImages[referenceImages.length - 1] ??
        null)
      : null;

  const containerCursorClass = isPanning
    ? 'cursor-grabbing'
    : isSpacePressed
      ? 'cursor-grab'
      : isFocusMode
        ? 'cursor-crosshair'
        : activeTool === 'select'
          ? 'cursor-default'
          : activeTool === 'text'
            ? 'cursor-text'
            : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      data-testid="canvas-viewport"
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault();
        }
      }}
      onDoubleClick={(e) => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const pagePt = screenToPage(
          e.clientX - rect.left,
          e.clientY - rect.top,
          useCanvasStore.getState().viewport,
        );
        objectInteractions.handleCanvasDoubleClick(pagePt);
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishActivePointer(e, false)}
      onPointerCancel={(e) => finishActivePointer(e, true)}
      onPointerLeave={handlePointerLeave}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative w-full h-full touch-none select-none overflow-hidden ${containerCursorClass}`}
    >
      {/* Layer 1: Paper Background + Imported Reference Images */}
      <canvas
        ref={bgCanvasRef}
        data-testid="canvas-background-layer"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Layer 2: Committed Strokes */}
      <canvas
        ref={committedCanvasRef}
        data-testid="canvas-committed-layer"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Layer 3: Active Live Stroke Overlay */}
      <canvas
        ref={liveCanvasRef}
        data-testid="canvas-live-layer"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Layer 3.5: Transient Ink-as-Prompt Glowing Focus Lasso + Floating Action Pill */}
      <InkFocusOverlay
        focusDraftPoints={focusDraftPoints}
        focusSelection={focusSelection}
        viewport={viewport}
        viewportSize={viewportSize}
        pageWidth={pageWidth}
        pageHeight={pageHeight}
        onSelectAction={handleFocusAction}
        onCancelSelection={clearFocusSelection}
      />

      {/* Interactive Selection Transform Box + Contextual Actions */}
      {!isFocusMode && activeTool === 'select' && !isPanning && !objectInteractions.textDraft && (
        <CanvasSelectionOverlay
          selectedStrokes={selectedStrokes}
          viewport={viewport}
          theme={theme}
          onPreviewTransforms={objectInteractions.setPreviewTransforms}
          onCommitTransforms={(updated, label) => updateStrokesBatch(updated, label)}
          onDuplicateSelected={() => duplicateStrokesByIds(selectedStrokeIds)}
          onDeleteSelected={() => {
            const ids = [...selectedStrokeIds];
            clearSelectedStrokes();
            eraseStrokesByIds(ids);
          }}
          onEditTextStroke={(stroke) => objectInteractions.openTextEditorForStroke(stroke)}
        />
      )}

      {/* Zero-Chrome Inline Canvas Text Input */}
      {objectInteractions.textDraft && (
        <CanvasTextEditor
          draft={objectInteractions.textDraft}
          viewport={viewport}
          theme={theme}
          onCommit={objectInteractions.commitTextDraft}
          onCancel={objectInteractions.cancelTextDraft}
        />
      )}

      {/* Interactive Reposition & Resize Frame when Adjusting Imported Screenshot */}
      {editableImage && (
        <PageImageOverlay
          image={editableImage}
          viewport={viewport}
          onUpdateTransform={(patch, persist) =>
            updatePageImage(editableImage.id, patch, activePageId, persist)
          }
          onFit={() => fitPageImage(editableImage.id, 0.86, activePageId)}
          onRemove={() => removePageImage(editableImage.id, activePageId)}
          onDone={() => setImageEditMode(false)}
        />
      )}

      {/* Drag-and-Drop Dropzone + Brush Cursor Preview */}
      <CanvasCursorOverlay
        isDragOverImage={isDragOverImage}
        cursor={cursor}
        isSpacePressed={isSpacePressed}
        isPanning={isPanning}
        isFocusMode={isFocusMode}
        activeTool={activeTool}
        activeColor={activeStrokeStyle.color}
        toolSizes={toolSizes}
        viewportScale={viewport.scale}
        theme={theme}
      />
    </div>
  );
}
