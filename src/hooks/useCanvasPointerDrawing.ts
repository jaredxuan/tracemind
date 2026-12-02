import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  StrokeInputProcessor,
  computePageEraserRadius,
  extractPointerSamples,
  findHitStrokeIds,
  screenToPage,
  type DrawTool,
  type PageReferenceImage,
  type Point,
  type Stroke,
  type ThemeMode,
  type ToolSizes,
} from '../core/canvas/index.ts';
import {
  analyzeInkFocusLasso,
  buildInkFocusPrompt,
  type GridFocusHighlight,
} from '../core/vision/index.ts';
import { updateCursorDomTransform } from '../components/canvasViewportHelpers.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import type { QHotkeySession } from './useCanvasKeyboard.ts';
import { useCanvasTouchGestures } from './useCanvasTouchGestures.ts';

export interface UseCanvasPointerDrawingOptions {
  readonly containerRef: MutableRefObject<HTMLDivElement | null>;
  readonly cursorElRef: MutableRefObject<HTMLDivElement | null>;
  readonly pageSizeRef: MutableRefObject<{ width: number; height: number }>;
  readonly erasedInGestureRef: MutableRefObject<Set<string>>;
  readonly isFocusDragRef: MutableRefObject<boolean>;
  readonly isSpacePressedRef: MutableRefObject<boolean>;
  readonly qHotkeyRef: MutableRefObject<QHotkeySession | null>;
  readonly restoreFocusAfterDragRef: MutableRefObject<boolean>;
  readonly activeTool: DrawTool;
  readonly toolSizes: ToolSizes;
  readonly viewportScale: number;
  readonly pressureSensitivity: boolean;
  readonly strokeSmoothing: number;
  readonly activePageId: string;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly theme: ThemeMode;
  readonly strokes: readonly Stroke[];
  readonly referenceImages: readonly PageReferenceImage[] | undefined;
  readonly processorRef: MutableRefObject<StrokeInputProcessor>;
  readonly objectInteractions: {
    readonly holdToShape: {
      readonly onStart: (pt: Point) => void;
      readonly onMove: (pt: Point) => void;
      readonly consumeSnappedStroke: () => Stroke | null;
    };
    readonly blurActiveTextDraftIfOpen: () => boolean;
    readonly handleObjectPointerDown: (
      pagePt: Point,
      event: React.PointerEvent<HTMLDivElement>,
    ) => 'handled' | 'text-opened' | false;
    readonly handleObjectPointerMove: (
      pagePt: Point,
      event: React.PointerEvent<HTMLDivElement>,
    ) => boolean;
    readonly handleObjectPointerUp: (
      pagePt: Point,
      cancelled: boolean,
      event: React.PointerEvent<HTMLDivElement>,
    ) => boolean;
    readonly resetObjectGestures: () => void;
  };
  readonly redrawCommitted: () => void;
  readonly clearLiveLayer: () => void;
  readonly scheduleLiveRedraw: () => void;
  readonly panByDelta: (dx: number, dy: number) => void;
  readonly commitStroke: (points: readonly ReturnType<StrokeInputProcessor['finish']>[number][]) => void;
  readonly commitStrokeObject: (stroke: Stroke, label?: string) => void;
  readonly eraseStrokesByIds: (ids: readonly string[]) => void;
  readonly setFocusMode: (enabled: boolean) => void;
  readonly setFocusSelection: (selection: ReturnType<typeof analyzeInkFocusLasso>) => void;
  readonly clearFocusSelection: () => void;
  readonly runScan: (params: {
    readonly pageId: string;
    readonly strokes: readonly Stroke[];
    readonly referenceImages: readonly PageReferenceImage[];
    readonly width: number;
    readonly height: number;
    readonly theme: ThemeMode;
    readonly userPromptOverride: string;
    readonly guidanceModeOverride: 'socratic' | 'standard';
    readonly focusHighlight: GridFocusHighlight;
  }) => Promise<void>;
}

/**
 * Coordinates freehand pointer capture, eraser sweeping, focus lasso capture,
 * palm rejection, and direct DOM cursor transform updates without 60Hz React renders.
 */
export function useCanvasPointerDrawing(options: UseCanvasPointerDrawingOptions) {
  const {
    containerRef,
    cursorElRef,
    pageSizeRef,
    erasedInGestureRef,
    isFocusDragRef,
    isSpacePressedRef,
    qHotkeyRef,
    restoreFocusAfterDragRef,
    activeTool,
    toolSizes,
    viewportScale,
    pressureSensitivity,
    strokeSmoothing,
    activePageId,
    pageWidth,
    pageHeight,
    theme,
    strokes,
    referenceImages,
    processorRef,
    objectInteractions,
    redrawCommitted,
    clearLiveLayer,
    scheduleLiveRedraw,
    panByDelta,
    commitStroke,
    commitStrokeObject,
    eraseStrokesByIds,
    setFocusMode,
    setFocusSelection,
    clearFocusSelection,
    runScan,
  } = options;

  const activePointerIdRef = useRef<number | null>(null);
  const activePointerKindRef = useRef<string | null>(null);
  const lastEraserPointRef = useRef<Point | null>(null);
  const focusPointsRef = useRef<Point[]>([]);
  const [focusDraftPoints, setFocusDraftPoints] = useState<Point[]>([]);

  useEffect(() => {
    processorRef.current.updateOptions({
      minDistance: Math.min(1.5, 1.5 / viewportScale),
      pressureSensitivity,
      penPressureSmoothing: strokeSmoothing,
      velocityPressureSmoothing: Math.max(0.15, Math.min(0.85, 0.85 - strokeSmoothing * 0.5)),
    });
  }, [pressureSensitivity, processorRef, strokeSmoothing, viewportScale]);

  const hideCursor = useCallback(() => {
    updateCursorDomTransform(cursorElRef, 0, 0, false);
  }, [cursorElRef]);

  const rollbackTrialGesture = useCallback(() => {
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
  }, [clearLiveLayer, erasedInGestureRef, isFocusDragRef, objectInteractions, processorRef, redrawCommitted]);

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
    onHideCursor: hideCursor,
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

    updateCursorDomTransform(cursorElRef, x, y, event.pointerType !== 'touch');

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

    const cursorVisible =
      event.pointerType !== 'touch' && !isSpacePressedRef.current && !activePanRef.current;
    updateCursorDomTransform(cursorElRef, hoverX, hoverY, cursorVisible);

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
      hideCursor();
    }
  };

  const handleFocusAction = (
    focusSelection: ReturnType<typeof analyzeInkFocusLasso>,
    mode: 'socratic' | 'standard',
  ) => {
    if (!focusSelection) return;
    const prompt = buildInkFocusPrompt({
      gridRangeLabel: focusSelection.gridRangeLabel,
      bounds: focusSelection.bounds,
      guidanceMode: mode,
    });
    const highlight: GridFocusHighlight = {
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

  return {
    isPanning,
    focusDraftPoints,
    handlePointerDown,
    handlePointerMove,
    finishActivePointer,
    handlePointerLeave,
    handleFocusAction,
  };
}
