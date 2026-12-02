import { useEffect, type RefObject } from 'react';
import { clampZoomScale } from '../core/canvas/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

/** Smooth cursor-anchored wheel and trackpad pinch zoom hook. */
export function useCanvasWheelZoom(containerRef: RefObject<HTMLDivElement | null>): void {
  const zoomAtScreenPoint = useCanvasStore((s) => s.zoomAtScreenPoint);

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
  }, [containerRef, zoomAtScreenPoint]);
}
