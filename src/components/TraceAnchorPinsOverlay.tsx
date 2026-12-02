import { useRef, useState } from 'react';
import type { TraceAnchorItem } from '../core/ai/index.ts';
import {
  pageToScreen,
  pickContrastingInkColor,
  resolveStrokeDisplayColor,
  type ThemeMode,
  type ViewportState,
} from '../core/canvas/index.ts';
import type { AiSpatialOffset } from '../store/traceStoreHelpers.ts';

export interface TraceAnchorPinsOverlayProps {
  readonly anchors: readonly TraceAnchorItem[];
  readonly anchorOffsets?: Readonly<Record<string, AiSpatialOffset>> | undefined;
  readonly activeStepHighlight: number | null;
  readonly pinnedStepIndex: number | null;
  readonly viewport: ViewportState;
  readonly theme: ThemeMode;
  readonly defaultStrokeColor: string;
  readonly onHoverStep: (stepIndex: number | null) => void;
  readonly onTogglePinStep: (stepIndex: number) => void;
  readonly onAnchorOffsetChange: (anchorId: string, dx: number, dy: number) => void;
}

/**
 * Interactive numbered spatial callout anchors (① ② ③) rendered cleanly in screen space
 * with region spotlight halos and zero-lag local drag previews committed on pointerup.
 */
export function TraceAnchorPinsOverlay({
  anchors,
  anchorOffsets,
  activeStepHighlight,
  pinnedStepIndex,
  viewport,
  theme,
  defaultStrokeColor,
  onHoverStep,
  onTogglePinStep,
  onAnchorOffsetChange,
}: TraceAnchorPinsOverlayProps) {
  const [dragPreview, setDragPreview] = useState<{
    readonly anchorId: string;
    readonly dx: number;
    readonly dy: number;
  } | null>(null);

  const anchorDragRef = useRef<{
    readonly anchor: TraceAnchorItem;
    readonly pointerId: number;
    readonly startClientX: number;
    readonly startClientY: number;
    readonly baseDx: number;
    readonly baseDy: number;
    currentDx: number;
    currentDy: number;
    moved: boolean;
  } | null>(null);

  return (
    <>
      {anchors.map((anchor, index) => {
        const storedOffset = anchorOffsets?.[anchor.id];
        const effectiveOffset =
          dragPreview && dragPreview.anchorId === anchor.id ? dragPreview : storedOffset;
        const resolvedX = anchor.x + (effectiveOffset?.dx ?? 0);
        const resolvedY = anchor.y + (effectiveOffset?.dy ?? 0);
        const screenPt = pageToScreen(resolvedX, resolvedY, viewport);
        const isHighlighted = activeStepHighlight === anchor.stepIndex;
        const isDimmed = activeStepHighlight !== null && !isHighlighted;
        const ringDiameter = Math.max(
          44,
          Math.min(136, Math.round((anchor.radius ?? 36) * 2 * viewport.scale)),
        );
        const accentColor = resolveStrokeDisplayColor(anchor.color ?? defaultStrokeColor, theme);
        const highlightedInk = pickContrastingInkColor(accentColor);

        return (
          <div
            key={anchor.id}
            data-testid={`trace-anchor-wrapper-${index}`}
            style={{
              left: screenPt.x,
              top: screenPt.y,
              opacity: isDimmed ? 0.32 : 1,
              transform: 'translate(-50%, -50%)',
            }}
            className="pointer-events-none absolute transition-opacity duration-150"
          >
            {/* Target Region Highlight Ring */}
            <div
              style={{
                width: ringDiameter,
                height: ringDiameter,
                borderColor: accentColor,
                backgroundColor: isHighlighted ? `${accentColor}1c` : `${accentColor}0a`,
                transform: isHighlighted
                  ? 'translate(-50%, -50%) scale(1.08)'
                  : 'translate(-50%, -50%) scale(1)',
              }}
              className="pointer-events-none absolute left-1/2 top-1/2 rounded-full border border-dashed transition-all duration-200"
            />

            {/* Draggable Numbered Pin */}
            <button
              type="button"
              data-testid={`trace-anchor-${index}`}
              aria-label={`锚点 ${anchor.number}：${anchor.title}`}
              aria-pressed={pinnedStepIndex === anchor.stepIndex}
              onMouseEnter={() => onHoverStep(anchor.stepIndex)}
              onMouseLeave={() => onHoverStep(null)}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                const baseDx = storedOffset?.dx ?? 0;
                const baseDy = storedOffset?.dy ?? 0;
                anchorDragRef.current = {
                  anchor,
                  pointerId: e.pointerId,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  baseDx,
                  baseDy,
                  currentDx: baseDx,
                  currentDy: baseDy,
                  moved: false,
                };
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore
                }
              }}
              onPointerMove={(e) => {
                const drag = anchorDragRef.current;
                if (!drag || drag.pointerId !== e.pointerId) return;
                e.stopPropagation();
                const dist = Math.hypot(
                  e.clientX - drag.startClientX,
                  e.clientY - drag.startClientY,
                );
                if (drag.moved || dist >= 4) {
                  drag.moved = true;
                  const dx =
                    drag.baseDx +
                    (e.clientX - drag.startClientX) / Math.max(0.1, viewport.scale);
                  const dy =
                    drag.baseDy +
                    (e.clientY - drag.startClientY) / Math.max(0.1, viewport.scale);
                  drag.currentDx = dx;
                  drag.currentDy = dy;
                  setDragPreview({ anchorId: drag.anchor.id, dx, dy });
                }
              }}
              onPointerUp={(e) => {
                const drag = anchorDragRef.current;
                if (!drag || drag.pointerId !== e.pointerId) return;
                anchorDragRef.current = null;
                setDragPreview(null);
                e.stopPropagation();
                try {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                } catch {
                  // Ignore
                }
                if (drag.moved) {
                  onAnchorOffsetChange(drag.anchor.id, drag.currentDx, drag.currentDy);
                } else {
                  onTogglePinStep(drag.anchor.stepIndex);
                }
              }}
              onPointerCancel={(e) => {
                if (anchorDragRef.current?.pointerId === e.pointerId) {
                  anchorDragRef.current = null;
                  setDragPreview(null);
                }
              }}
              style={{
                backgroundColor: isHighlighted ? accentColor : undefined,
                borderColor: isHighlighted ? accentColor : undefined,
                color: isHighlighted ? highlightedInk : undefined,
              }}
              className={`pointer-events-auto relative flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold tabular-nums shadow-md border-2 transition-all duration-150 cursor-grab active:cursor-grabbing ${
                isHighlighted
                  ? 'scale-125 ring-4 ring-black/10 dark:ring-white/20'
                  : 'bg-white text-zinc-900 border-zinc-900 hover:scale-110 dark:bg-zinc-900 dark:text-zinc-100 dark:border-zinc-100'
              }`}
            >
              {anchor.number}
            </button>

            {/* Active Anchor Callout Title */}
            {isHighlighted && (
              <div
                data-testid={`trace-anchor-callout-${index}`}
                className="pointer-events-none absolute left-1/2 top-full mt-2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-zinc-900/90 text-white text-[11px] font-medium shadow-lg backdrop-blur-md dark:bg-zinc-100/95 dark:text-zinc-900 whitespace-nowrap max-w-56 truncate"
              >
                {anchor.title}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
