import { useCallback, useRef, useState, type MutableRefObject } from 'react';
import { clampZoomScale, screenToPage, type Point } from '../core/canvas/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export interface UseCanvasTouchGesturesOptions {
  readonly containerRef: MutableRefObject<HTMLDivElement | null>;
  readonly isSpacePressedRef: MutableRefObject<boolean>;
  readonly activePointerIdRef: MutableRefObject<number | null>;
  readonly onRollbackTrial: () => void;
  readonly onHideCursor: () => void;
  readonly onPanByDelta: (dx: number, dy: number) => void;
}

/**
 * Coordinates Space+Drag / Middle-Click viewport panning and 2-finger pinch-zoom gestures.
 */
export function useCanvasTouchGestures(options: UseCanvasTouchGesturesOptions) {
  const {
    containerRef,
    isSpacePressedRef,
    activePointerIdRef,
    onRollbackTrial,
    onHideCursor,
    onPanByDelta,
  } = options;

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

  const handleNavigationPointerDown = useCallback(
    (x: number, y: number, event: React.PointerEvent<HTMLDivElement>): boolean => {
      if (event.pointerType === 'touch') {
        activeTouchesRef.current.set(event.pointerId, { x, y });
        if (activeTouchesRef.current.size >= 2) {
          suppressTouchStrokeRef.current = true;
          onRollbackTrial();

          const touches = Array.from(activeTouchesRef.current.values());
          const p1 = touches[0]!;
          const p2 = touches[1]!;
          pinchSessionRef.current = {
            prevMidX: (p1.x + p2.x) / 2,
            prevMidY: (p1.y + p2.y) / 2,
            prevDist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
          };
          onHideCursor();
          return true;
        }
        if (suppressTouchStrokeRef.current) {
          return true;
        }
      }

      const isPanMouseTrigger =
        event.pointerType === 'mouse' &&
        (event.button === 1 || (isSpacePressedRef.current && event.button === 0));

      if (
        isPanMouseTrigger &&
        activePointerIdRef.current === null &&
        activePanRef.current === null
      ) {
        event.preventDefault();
        activePanRef.current = {
          pointerId: event.pointerId,
          lastX: x,
          lastY: y,
        };
        setIsPanning(true);
        try {
          containerRef.current?.setPointerCapture(event.pointerId);
        } catch {
          // Ignore synthetic events
        }
        return true;
      }

      return false;
    },
    [activePointerIdRef, containerRef, isSpacePressedRef, onHideCursor, onRollbackTrial],
  );

  const handleNavigationPointerMove = useCallback(
    (x: number, y: number, event: React.PointerEvent<HTMLDivElement>): boolean => {
      if (activePanRef.current?.pointerId === event.pointerId) {
        const dx = x - activePanRef.current.lastX;
        const dy = y - activePanRef.current.lastY;
        activePanRef.current.lastX = x;
        activePanRef.current.lastY = y;
        onPanByDelta(dx, dy);
        return true;
      }

      if (event.pointerType === 'touch' && activeTouchesRef.current.has(event.pointerId)) {
        activeTouchesRef.current.set(event.pointerId, { x, y });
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
            return true;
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
          return true;
        }
        if (suppressTouchStrokeRef.current) {
          return true;
        }
      }

      return false;
    },
    [onPanByDelta],
  );

  const handleNavigationPointerEnd = useCallback(
    (event: React.PointerEvent<HTMLDivElement>): boolean => {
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
        activePanRef.current = null;
        setIsPanning(false);
        return true;
      }

      return false;
    },
    [containerRef],
  );

  return {
    activePanRef,
    isPanning,
    handleNavigationPointerDown,
    handleNavigationPointerMove,
    handleNavigationPointerEnd,
  };
}
