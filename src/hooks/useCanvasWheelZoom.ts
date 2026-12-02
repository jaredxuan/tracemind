import { useEffect, type RefObject } from 'react';
import { clampZoomScale } from '../core/canvas/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { isAnyModalDialogOpen } from './useCanvasKeyboard.ts';

export type ClassifiedWheelGesture =
  | {
      readonly kind: 'zoom';
      readonly factor: number;
    }
  | {
      readonly kind: 'pan';
      readonly panDeltaX: number;
      readonly panDeltaY: number;
    };

function normalizeWheelDelta(rawDelta: number, deltaMode: number): number {
  if (deltaMode === 1) return rawDelta * 16;
  if (deltaMode === 2) return rawDelta * 300;
  return rawDelta;
}

/**
 * Separates ctrl/meta pinch-zoom gestures from 2-finger trackpad scroll / wheel panning
 * so trackpad scrolling pans naturally instead of being hijacked into zoom.
 */
export function classifyWheelGesture(event: {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}): ClassifiedWheelGesture | null {
  const normX = normalizeWheelDelta(event.deltaX, event.deltaMode);
  const normY = normalizeWheelDelta(event.deltaY, event.deltaMode);

  if (event.ctrlKey || event.metaKey) {
    if (Math.abs(normY) < 0.01) {
      return null;
    }
    const clampedDelta = Math.max(-120, Math.min(120, normY));
    const isPrecisionPinch = Math.abs(clampedDelta) <= 40;
    const sensitivity = isPrecisionPinch ? 0.008 : 0.0022;
    return {
      kind: 'zoom',
      factor: Math.exp(-clampedDelta * sensitivity),
    };
  }

  let scrollX = normX;
  let scrollY = normY;
  if (event.shiftKey && Math.abs(scrollX) < 0.01 && Math.abs(scrollY) >= 0.01) {
    scrollX = scrollY;
    scrollY = 0;
  }

  if (Math.abs(scrollX) < 0.01 && Math.abs(scrollY) < 0.01) {
    return null;
  }

  return {
    kind: 'pan',
    panDeltaX: scrollX === 0 ? 0 : -scrollX,
    panDeltaY: scrollY === 0 ? 0 : -scrollY,
  };
}

/** Smooth cursor-anchored pinch-zoom & trackpad two-finger panning hook. */
export function useCanvasWheelZoom(containerRef: RefObject<HTMLDivElement | null>): void {
  const zoomAtScreenPoint = useCanvasStore((s) => s.zoomAtScreenPoint);
  const panByDelta = useCanvasStore((s) => s.panByDelta);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (event: WheelEvent) => {
      if (isAnyModalDialogOpen()) {
        return;
      }
      event.preventDefault();

      const gesture = classifyWheelGesture(event);
      if (!gesture) {
        return;
      }

      if (gesture.kind === 'pan') {
        panByDelta(gesture.panDeltaX, gesture.panDeltaY);
        return;
      }

      const rect = container.getBoundingClientRect();
      const anchorX = event.clientX - rect.left;
      const anchorY = event.clientY - rect.top;
      const currentScale = useCanvasStore.getState().viewport.scale;
      zoomAtScreenPoint(clampZoomScale(currentScale * gesture.factor), anchorX, anchorY);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [containerRef, panByDelta, zoomAtScreenPoint]);
}
