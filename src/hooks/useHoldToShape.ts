import { useCallback, useRef } from 'react';
import {
  tryRecognizeHoldShape,
  type Point,
  type Stroke,
  type StrokePoint,
  type StrokeStyle,
} from '../core/canvas/index.ts';

export interface UseHoldToShapeOptions {
  readonly getPoints: () => readonly StrokePoint[];
  readonly getStyle: () => StrokeStyle;
  readonly getPageId: () => string;
  readonly getScale: () => number;
  readonly onSnapChange: () => void;
}

/**
 * Manages the pen draw-and-hold auto-shape gesture (~420ms dwell recognizes line / rect / ellipse)
 * while letting freehand drawing cancel back cleanly if the user keeps sketching.
 */
export function useHoldToShape(options: UseHoldToShapeOptions) {
  const timerRef = useRef<number | null>(null);
  const anchorRef = useRef<Point | null>(null);
  const snappedStrokeRef = useRef<Stroke | null>(null);

  const cancelTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    cancelTimer();
    anchorRef.current = null;
    if (snappedStrokeRef.current !== null) {
      snappedStrokeRef.current = null;
      options.onSnapChange();
    }
  }, [cancelTimer, options]);

  const scheduleCheck = useCallback(() => {
    cancelTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const pts = options.getPoints();
      const snapped = tryRecognizeHoldShape(pts, options.getStyle(), options.getPageId());
      if (snapped) {
        snappedStrokeRef.current = snapped;
        options.onSnapChange();
      }
    }, 420);
  }, [cancelTimer, options]);

  const onStart = useCallback(
    (pt: Point) => {
      cancelTimer();
      snappedStrokeRef.current = null;
      anchorRef.current = pt;
      scheduleCheck();
    },
    [cancelTimer, scheduleCheck],
  );

  const onMove = useCallback(
    (pt: Point) => {
      const scale = Math.max(0.5, options.getScale());
      const anchor = anchorRef.current;
      const moveThresh = (snappedStrokeRef.current ? 12 : 5) / scale;

      if (!anchor || Math.hypot(pt.x - anchor.x, pt.y - anchor.y) > moveThresh) {
        anchorRef.current = pt;
        if (snappedStrokeRef.current !== null) {
          snappedStrokeRef.current = null;
          options.onSnapChange();
        }
        scheduleCheck();
      }
    },
    [options, scheduleCheck],
  );

  const consumeSnappedStroke = useCallback((): Stroke | null => {
    cancelTimer();
    anchorRef.current = null;
    const result = snappedStrokeRef.current;
    snappedStrokeRef.current = null;
    return result;
  }, [cancelTimer]);

  return {
    snappedStrokeRef,
    onStart,
    onMove,
    consumeSnappedStroke,
    reset,
  };
}
