import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StrokeInputProcessor,
  drawLiveStrokeToContext,
  drawPaperBackground,
  extractPointerSamples,
  findHitStrokeIds,
  renderCommittedStrokes,
  resolveStrokeDisplayColor,
  type Point,
  type StrokeStyle,
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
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

  const commitStroke = useCanvasStore((s) => s.commitStroke);
  const eraseStrokesByIds = useCanvasStore((s) => s.eraseStrokesByIds);
  const setViewportSize = useCanvasStore((s) => s.setViewportSize);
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

  const processorRef = useRef<StrokeInputProcessor>(new StrokeInputProcessor());
  const activePointerIdRef = useRef<number | null>(null);
  const activePointerKindRef = useRef<string | null>(null);
  const rafIdRef = useRef<number | null>(null);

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
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;
    drawPaperBackground(ctx, width, height, paperBackground, theme);
    if (showReferenceGrid) {
      const metrics = computeGridMetrics(width, height);
      drawReferenceRulerGrid(ctx, metrics, theme, { transparentBackground: true });
    }
  }, [paperBackground, showReferenceGrid, theme]);

  const redrawCommitted = useCallback(() => {
    const canvas = committedCanvasRef.current;
    if (!canvas) return;
    const { width, height, dpr } = viewportSizeRef.current;
    const ctx = syncCanvasResolution(canvas, width, height, dpr);
    if (!ctx) return;
    renderCommittedStrokes(
      ctx,
      width,
      height,
      strokes,
      theme,
      erasedInGestureRef.current.size > 0 ? erasedInGestureRef.current : undefined,
    );
  }, [strokes, theme]);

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
      pressureSensitivity,
      penPressureSmoothing: strokeSmoothing,
      velocityPressureSmoothing: Math.max(0.15, Math.min(0.85, 0.85 - strokeSmoothing * 0.5)),
    });
  }, [pressureSensitivity, strokeSmoothing]);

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
      drawLiveStrokeToContext(
        ctx,
        processorRef.current.getPoints(),
        activeStrokeStyle,
        theme,
      );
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

  // Global keyboard shortcuts (Undo/Redo & quick tool switches)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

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

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [redo, setTool, undo]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // Ignore secondary/context mouse clicks
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    // Palm rejection: ignore stray touch events while a stylus stroke is active
    if (
      activePointerIdRef.current !== null &&
      activePointerKindRef.current === 'pen' &&
      event.pointerType === 'touch'
    ) {
      return;
    }

    if (activePointerIdRef.current !== null) {
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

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

    if (activeTool === 'eraser') {
      erasedInGestureRef.current = new Set();
      lastEraserPointRef.current = { x, y };
      const radius = toolSizes.eraser / 2;
      const hits = findHitStrokeIds(strokes, { x, y }, { x, y }, radius);
      if (hits.length > 0) {
        for (const id of hits) {
          erasedInGestureRef.current.add(id);
        }
        redrawCommitted();
      }
      return;
    }

    processorRef.current.start({
      x,
      y,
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

    setCursor({
      x: hoverX,
      y: hoverY,
      visible: event.pointerType !== 'touch',
      pointerType: event.pointerType,
    });

    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    const samples = extractPointerSamples(event.nativeEvent, rect);

    if (activeTool === 'eraser') {
      const radius = toolSizes.eraser / 2;
      let changed = false;
      for (const sample of samples) {
        const prev = lastEraserPointRef.current ?? { x: sample.x, y: sample.y };
        const hits = findHitStrokeIds(
          strokes,
          prev,
          { x: sample.x, y: sample.y },
          radius,
          erasedInGestureRef.current,
        );
        if (hits.length > 0) {
          for (const id of hits) {
            erasedInGestureRef.current.add(id);
          }
          changed = true;
        }
        lastEraserPointRef.current = { x: sample.x, y: sample.y };
      }

      if (changed) {
        redrawCommitted();
      }
      return;
    }

    let appended = false;
    for (const sample of samples) {
      if (processorRef.current.push(sample)) {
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
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }

    const container = containerRef.current;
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
    const finalPoints = processorRef.current.finish({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      pressure: event.pressure,
      pointerType: event.pointerType,
      t: event.timeStamp,
    });

    if (finalPoints.length > 0) {
      commitStroke(finalPoints);
    }
  };

  const handlePointerLeave = () => {
    if (activePointerIdRef.current === null) {
      setCursor((prev) => ({ ...prev, visible: false }));
    }
  };

  const cursorDiameter =
    activeTool === 'eraser'
      ? toolSizes.eraser
      : Math.max(6, Math.min(toolSizes[activeTool], 48));

  const cursorColor =
    activeTool === 'eraser'
      ? undefined
      : resolveStrokeDisplayColor(activeStrokeStyle.color, theme);

  return (
    <div
      ref={containerRef}
      data-testid="canvas-viewport"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishActivePointer(e, false)}
      onPointerCancel={(e) => finishActivePointer(e, true)}
      onPointerLeave={handlePointerLeave}
      className="relative w-full h-full touch-none select-none overflow-hidden cursor-crosshair"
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
      {cursor.visible && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-0 left-0 rounded-full transition-[width,height] duration-75"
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
