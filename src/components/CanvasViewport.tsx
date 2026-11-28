import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
  StrokeInputProcessor,
  clampZoomScale,
  computePageEraserRadius,
  drawLiveStrokeToContext,
  drawPaperBackground,
  extractPointerSamples,
  findHitStrokeIds,
  renderCommittedStrokes,
  resolveStrokeDisplayColor,
  screenToPage,
  type Point,
  type StrokeStyle,
  type ViewportState,
} from '../core/canvas/index.ts';
import {
  computeGridMetrics,
  drawReferenceRulerGrid,
} from '../core/vision/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

interface CursorPreview {
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
  readonly pointerType: string;
}

function syncCanvasResolution(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
): CanvasRenderingContext2D | null {
  const targetWidth = Math.max(1, Math.floor(width * dpr));
  const targetHeight = Math.max(1, Math.floor(height * dpr));

  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function applyPageCanvasTransform(
  ctx: CanvasRenderingContext2D,
  pageWidth: number,
  pageHeight: number,
  dpr: number,
  viewport: ViewportState,
): void {
  ctx.setTransform(
    dpr * viewport.scale,
    0,
    0,
    dpr * viewport.scale,
    viewport.offsetX * dpr,
    viewport.offsetY * dpr,
  );
  ctx.beginPath();
  ctx.rect(0, 0, pageWidth, pageHeight);
  ctx.clip();
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT') {
    const inputType = (target as HTMLInputElement).type.toLowerCase();
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes(
      inputType,
    );
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[contenteditable="true"]'));
}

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

  const commitStroke = useCanvasStore((s) => s.commitStroke);
  const eraseStrokesByIds = useCanvasStore((s) => s.eraseStrokesByIds);
  const setViewportSize = useCanvasStore((s) => s.setViewportSize);
  const zoomAtScreenPoint = useCanvasStore((s) => s.zoomAtScreenPoint);
  const panByDelta = useCanvasStore((s) => s.panByDelta);
  const resetViewport = useCanvasStore((s) => s.resetViewport);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const setTool = useCanvasStore((s) => s.setTool);

  const activePage = useMemo(
    () => pages.find((page) => page.id === activePageId),
    [pages, activePageId],
  );
  const paperBackground = activePage?.background ?? 'dots';

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const committedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const viewportSizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
    dpr: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1,
  });

  const viewportRef = useRef<ViewportState>(viewport);
  viewportRef.current = viewport;

  const processorRef = useRef<StrokeInputProcessor>(new StrokeInputProcessor());
  const activePointerIdRef = useRef<number | null>(null);
  const activePointerKindRef = useRef<string | null>(null);
  const rafIdRef = useRef<number | null>(null);

  // Panning & multi-touch gesture refs
  const isSpacePressedRef = useRef(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const activePanRef = useRef<{
    readonly pointerId: number;
    lastX: number;
    lastY: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const activeTouchesRef = useRef<Map<number, Point>>(new Map());
  const pinchSessionRef = useRef<{
    prevMidX: number;
    prevMidY: number;
    prevDist: number;
  } | null>(null);
  const suppressTouchStrokeRef = useRef(false);

  // Eraser drag session state (kept in refs for zero-lag sweeps, committed once on pointerup)
  const erasedInGestureRef = useRef<Set<string>>(new Set());
  const lastEraserPointRef = useRef<Point | null>(null);

  const [cursor, setCursor] = useState<CursorPreview>({
    x: 0,
    y: 0,
    visible: false,
    pointerType: 'mouse',
  });

  const activeStrokeStyle = useMemo<StrokeStyle>(() => {
    const tool = activeTool === 'highlighter' ? 'highlighter' : 'pen';
    return {
      tool,
      color: tool === 'highlighter' ? highlighterColor : penColor,
      size: toolSizes[tool],
      opacity: PEN_HIGHLIGHTER_DEFAULT_OPACITY[tool],
    };
  }, [activeTool, highlighterColor, penColor, toolSizes]);

  const redrawBackground = useCallback(() => {
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const vp = viewportRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    const isAtIdentity =
      Math.abs(vp.scale - 1) < 1e-4 &&
      Math.abs(vp.offsetX) < 0.5 &&
      Math.abs(vp.offsetY) < 0.5;

    if (!isAtIdentity) {
      // Soft drafting desk backdrop + sheet elevation frame when zoomed or panned
      ctx.fillStyle = theme === 'dark' ? '#07090e' : '#e4e4e7';
      ctx.fillRect(0, 0, width, height);

      const sheetW = width * vp.scale;
      const sheetH = height * vp.scale;
      ctx.save();
      ctx.shadowColor =
        theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(24, 24, 27, 0.14)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = theme === 'dark' ? '#0f1117' : '#fafaf9';
      ctx.fillRect(vp.offsetX, vp.offsetY, sheetW, sheetH);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle =
        theme === 'dark' ? 'rgba(255, 255, 255, 0.12)' : 'rgba(24, 24, 27, 0.12)';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        Math.round(vp.offsetX) + 0.5,
        Math.round(vp.offsetY) + 0.5,
        Math.round(sheetW),
        Math.round(sheetH),
      );
      ctx.restore();
    }

    ctx.save();
    applyPageCanvasTransform(ctx, width, height, dpr, vp);
    drawPaperBackground(ctx, width, height, paperBackground, theme);
    if (showReferenceGrid) {
      const metrics = computeGridMetrics(width, height);
      drawReferenceRulerGrid(ctx, metrics, theme, { transparentBackground: true });
    }
    ctx.restore();
  }, [paperBackground, showReferenceGrid, theme, viewport]);

  const redrawCommitted = useCallback(() => {
    const canvas = committedCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const vp = viewportRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    ctx.save();
    applyPageCanvasTransform(ctx, width, height, dpr, vp);
    renderCommittedStrokes(
      ctx,
      width,
      height,
      strokes,
      theme,
      erasedInGestureRef.current.size > 0 ? erasedInGestureRef.current : undefined,
    );
    ctx.restore();
  }, [strokes, theme, viewport]);

  const clearLiveLayer = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
  }, []);

  const redrawBackgroundRef = useRef(redrawBackground);
  const redrawCommittedRef = useRef(redrawCommitted);
  const clearLiveLayerRef = useRef(clearLiveLayer);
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
      const ctx = syncCanvasResolution(canvas, width, height, dpr);
      if (!ctx) return;

      ctx.clearRect(0, 0, width, height);
      ctx.save();
      applyPageCanvasTransform(ctx, width, height, dpr, viewportRef.current);
      drawLiveStrokeToContext(
        ctx,
        processorRef.current.getPoints(),
        activeStrokeStyle,
        theme,
      );
      ctx.restore();
    });
  }, [activeStrokeStyle, theme]);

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

  // Smooth wheel & trackpad pinch zoom centered under cursor (non-passive to block browser zoom)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (Math.abs(event.deltaY) < 0.01) {
        return;
      }

      const rect = container.getBoundingClientRect();
      const anchorX = event.clientX - rect.left;
      const anchorY = event.clientY - rect.top;

      let normalizedDeltaY = event.deltaY;
      if (event.deltaMode === 1) {
        normalizedDeltaY *= 16;
      } else if (event.deltaMode === 2) {
        normalizedDeltaY *= 300;
      }

      const clampedDelta = Math.max(-120, Math.min(120, normalizedDeltaY));
      const isPrecisionPinch = (event.ctrlKey || event.metaKey) && Math.abs(clampedDelta) <= 40;
      const sensitivity = isPrecisionPinch ? 0.008 : 0.0022;
      const factor = Math.exp(-clampedDelta * sensitivity);

      const currentScale = useCanvasStore.getState().viewport.scale;
      zoomAtScreenPoint(clampZoomScale(currentScale * factor), anchorX, anchorY);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [zoomAtScreenPoint]);

  // Global keyboard shortcuts (Space pan, Ctrl/Cmd+0 reset, Undo/Redo & quick tool switches)
  useEffect(() => {
    const releaseSpace = () => {
      if (isSpacePressedRef.current) {
        isSpacePressedRef.current = false;
        setIsSpacePressed(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableEventTarget(event.target) || isEditableEventTarget(document.activeElement)) {
        return;
      }

      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if ((event.code === 'Space' || event.key === ' ') && !mod && !event.altKey) {
        event.preventDefault();
        if (!isSpacePressedRef.current) {
          isSpacePressedRef.current = true;
          setIsSpacePressed(true);
        }
        return;
      }

      if (mod && (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0')) {
        event.preventDefault();
        resetViewport();
        return;
      }

      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if (mod && key === 'y') {
        event.preventDefault();
        redo();
        return;
      }

      if (!mod && !event.altKey) {
        if (key === 'p') {
          setTool('pen');
        } else if (key === 'h') {
          setTool('highlighter');
        } else if (key === 'e') {
          setTool('eraser');
        }
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === ' ') {
        releaseSpace();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', releaseSpace);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', releaseSpace);
    };
  }, [redo, resetViewport, setTool, undo]);

  const rollbackTrialGesture = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    activePointerIdRef.current = null;
    activePointerKindRef.current = null;
    processorRef.current.reset();
    clearLiveLayer();

    if (erasedInGestureRef.current.size > 0 || lastEraserPointRef.current !== null) {
      erasedInGestureRef.current = new Set();
      lastEraserPointRef.current = null;
      redrawCommitted();
    }
  }, [clearLiveLayer, redrawCommitted]);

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

    // Track multi-touch gestures (2-finger pinch zoom & pan) and roll back any 1-finger trial ink
    if (event.pointerType === 'touch') {
      activeTouchesRef.current.set(event.pointerId, { x, y });
      if (activeTouchesRef.current.size >= 2) {
        suppressTouchStrokeRef.current = true;
        rollbackTrialGesture();

        const touches = Array.from(activeTouchesRef.current.values());
        const p1 = touches[0]!;
        const p2 = touches[1]!;
        pinchSessionRef.current = {
          prevMidX: (p1.x + p2.x) / 2,
          prevMidY: (p1.y + p2.y) / 2,
          prevDist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        };
        setCursor((prev) => ({ ...prev, visible: false }));
        return;
      }
      if (suppressTouchStrokeRef.current) {
        return;
      }
    }

    // Space + Left drag OR Middle mouse button drag -> Bounded Viewport Pan
    const isPanMouseTrigger =
      event.pointerType === 'mouse' &&
      (event.button === 1 || (isSpacePressedRef.current && event.button === 0));

    if (isPanMouseTrigger && activePointerIdRef.current === null && activePanRef.current === null) {
      event.preventDefault();
      activePanRef.current = {
        pointerId: event.pointerId,
        lastX: x,
        lastY: y,
      };
      setIsPanning(true);
      try {
        container.setPointerCapture(event.pointerId);
      } catch {
        // Ignore
      }
      return;
    }

    // Ignore secondary/context mouse clicks
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    if (activePointerIdRef.current !== null || activePanRef.current !== null) {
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

    const vp = useCanvasStore.getState().viewport;
    const pagePt = screenToPage(x, y, vp);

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
    scheduleLiveRedraw();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const hoverX = event.clientX - rect.left;
    const hoverY = event.clientY - rect.top;

    // Active mouse panning (Space+Drag or Middle Drag)
    if (activePanRef.current?.pointerId === event.pointerId) {
      const dx = hoverX - activePanRef.current.lastX;
      const dy = hoverY - activePanRef.current.lastY;
      activePanRef.current.lastX = hoverX;
      activePanRef.current.lastY = hoverY;
      panByDelta(dx, dy);
      return;
    }

    // Active touch tracking (2-finger pinch & pan)
    if (event.pointerType === 'touch' && activeTouchesRef.current.has(event.pointerId)) {
      activeTouchesRef.current.set(event.pointerId, { x: hoverX, y: hoverY });
      if (activeTouchesRef.current.size >= 2) {
        const touches = Array.from(activeTouchesRef.current.values());
        const p1 = touches[0]!;
        const p2 = touches[1]!;
        const currMidX = (p1.x + p2.x) / 2;
        const currMidY = (p1.y + p2.y) / 2;
        const currDist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));

        const prev = pinchSessionRef.current;
        if (!prev) {
          pinchSessionRef.current = {
            prevMidX: currMidX,
            prevMidY: currMidY,
            prevDist: currDist,
          };
          return;
        }

        const store = useCanvasStore.getState();
        const vp = store.viewport;
        const nextScale = clampZoomScale(vp.scale * (currDist / Math.max(10, prev.prevDist)));
        const anchorPage = screenToPage(prev.prevMidX, prev.prevMidY, vp);

        store.setViewport({
          scale: nextScale,
          offsetX: currMidX - anchorPage.x * nextScale,
          offsetY: currMidY - anchorPage.y * nextScale,
        });

        pinchSessionRef.current = {
          prevMidX: currMidX,
          prevMidY: currMidY,
          prevDist: currDist,
        };
        return;
      }
      if (suppressTouchStrokeRef.current) {
        return;
      }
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
    const screenSamples = extractPointerSamples(event.nativeEvent, rect);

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
    for (const sample of screenSamples) {
      const pageSample = screenToPage(sample.x, sample.y, vp);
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
  };

  const finishActivePointer = (
    event: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const container = containerRef.current;

    if (event.pointerType === 'touch') {
      activeTouchesRef.current.delete(event.pointerId);
      if (activeTouchesRef.current.size < 2) {
        pinchSessionRef.current = null;
      }
      if (activeTouchesRef.current.size === 0) {
        suppressTouchStrokeRef.current = false;
      }
    }

    if (activePanRef.current?.pointerId === event.pointerId) {
      if (container) {
        try {
          if (container.hasPointerCapture(event.pointerId)) {
            container.releasePointerCapture(event.pointerId);
          }
        } catch {
          // Ignore
        }
      }
      activePanRef.current = null;
      setIsPanning(false);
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

    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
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

    clearLiveLayer();

    if (cancelled || !container) {
      return;
    }

    const rect = container.getBoundingClientRect();
    const vp = useCanvasStore.getState().viewport;
    const finalPagePt = screenToPage(event.clientX - rect.left, event.clientY - rect.top, vp);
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

  const cursorDiameter =
    activeTool === 'eraser'
      ? toolSizes.eraser
      : Math.max(4, Math.min(toolSizes[activeTool] * viewport.scale, 96));

  const cursorColor =
    activeTool === 'eraser'
      ? undefined
      : resolveStrokeDisplayColor(activeStrokeStyle.color, theme);

  const containerCursorClass = isPanning
    ? 'cursor-grabbing'
    : isSpacePressed
      ? 'cursor-grab'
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
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishActivePointer(e, false)}
      onPointerCancel={(e) => finishActivePointer(e, true)}
      onPointerLeave={handlePointerLeave}
      className={`relative w-full h-full touch-none select-none overflow-hidden ${containerCursorClass}`}
    >
      {/* Layer 1: Paper Background (Dots / Grid / Ruled / Blank) */}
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

      {/* Floating Brush / Eraser Cursor Preview */}
      {cursor.visible && !isSpacePressed && !isPanning && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 rounded-full transition-[width,height] duration-75"
          style={{
            width: cursorDiameter,
            height: cursorDiameter,
            transform: `translate3d(${cursor.x - cursorDiameter / 2}px, ${cursor.y - cursorDiameter / 2}px, 0)`,
            border:
              activeTool === 'eraser'
                ? theme === 'dark'
                  ? '1.5px solid rgba(244, 244, 245, 0.78)'
                  : '1.5px solid rgba(24, 24, 27, 0.72)'
                : `1.5px solid ${cursorColor ?? '#18181b'}`,
            backgroundColor:
              activeTool === 'eraser'
                ? theme === 'dark'
                  ? 'rgba(255, 255, 255, 0.08)'
                  : 'rgba(24, 24, 27, 0.06)'
                : activeTool === 'highlighter'
                  ? `${cursorColor ?? '#fde047'}44`
                  : 'transparent',
          }}
        />
      )}
    </div>
  );
}
