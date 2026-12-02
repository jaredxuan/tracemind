import { useRef, useState } from 'react';
import { Check, Maximize2, Move, Trash2 } from 'lucide-react';
import {
  pageToScreen,
  type FittedImageRect,
  type PageReferenceImage,
  type ViewportState,
} from '../core/canvas/index.ts';

export interface PageImageOverlayProps {
  readonly image: PageReferenceImage;
  readonly viewport: ViewportState;
  readonly onUpdateTransform: (
    patch: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    persist: boolean,
  ) => void;
  readonly onFit: () => void;
  readonly onRemove: () => void;
  readonly onDone: () => void;
}

/**
 * Interactive reposition and corner-resize frame shown over a selected screenshot
 * using local drag state during pointermove and committing once to the store on pointerup.
 */
export function PageImageOverlay({
  image,
  viewport,
  onUpdateTransform,
  onFit,
  onRemove,
  onDone,
}: PageImageOverlayProps) {
  const [draftRect, setDraftRect] = useState<FittedImageRect | null>(null);

  const dragSessionRef = useRef<{
    readonly kind: 'move' | 'resize';
    readonly pointerId: number;
    readonly startClientX: number;
    readonly startClientY: number;
    readonly startX: number;
    readonly startY: number;
    readonly startWidth: number;
    readonly startHeight: number;
    latestRect: FittedImageRect;
    moved: boolean;
  } | null>(null);

  const activeRect = draftRect ?? {
    x: image.x,
    y: image.y,
    width: image.width,
    height: image.height,
  };
  const topLeft = pageToScreen(activeRect.x, activeRect.y, viewport);
  const screenWidth = Math.max(24, activeRect.width * viewport.scale);
  const screenHeight = Math.max(24, activeRect.height * viewport.scale);
  const aspectRatio =
    image.naturalHeight > 0
      ? image.naturalWidth / image.naturalHeight
      : image.width / Math.max(1, image.height);

  const startGesture = (
    kind: 'move' | 'resize',
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    event.stopPropagation();
    event.preventDefault();
    const initialRect: FittedImageRect = {
      x: image.x,
      y: image.y,
      width: image.width,
      height: image.height,
    };
    dragSessionRef.current = {
      kind,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: image.x,
      startY: image.y,
      startWidth: image.width,
      startHeight: image.height,
      latestRect: initialRect,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic environments without pointer capture
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    event.stopPropagation();

    const dist = Math.hypot(
      event.clientX - session.startClientX,
      event.clientY - session.startClientY,
    );
    if (!session.moved && dist < 2) {
      return;
    }
    session.moved = true;

    const dxPage = (event.clientX - session.startClientX) / Math.max(0.1, viewport.scale);
    const dyPage = (event.clientY - session.startClientY) / Math.max(0.1, viewport.scale);

    const nextRect: FittedImageRect =
      session.kind === 'move'
        ? {
            x: Math.round(session.startX + dxPage),
            y: Math.round(session.startY + dyPage),
            width: session.startWidth,
            height: session.startHeight,
          }
        : (() => {
            const delta =
              Math.abs(dxPage) >= Math.abs(dyPage * aspectRatio) ? dxPage : dyPage * aspectRatio;
            const nextW = Math.max(64, Math.round(session.startWidth + delta));
            const nextH = Math.max(48, Math.round(nextW / Math.max(0.05, aspectRatio)));
            return {
              x: session.startX,
              y: session.startY,
              width: nextW,
              height: nextH,
            };
          })();

    session.latestRect = nextRect;
    setDraftRect(nextRect);
  };

  const endGesture = (
    event: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    dragSessionRef.current = null;
    setDraftRect(null);
    event.stopPropagation();

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore
    }

    if (!cancelled && session.moved) {
      onUpdateTransform(session.latestRect, true);
    }
  };

  return (
    <div
      data-testid="page-image-edit-frame"
      onPointerDown={(e) => startGesture('move', e)}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => endGesture(e, false)}
      onPointerCancel={(e) => endGesture(e, true)}
      style={{
        left: topLeft.x,
        top: topLeft.y,
        width: screenWidth,
        height: screenHeight,
      }}
      className="absolute z-30 cursor-move border-2 border-dashed border-zinc-900/70 bg-zinc-900/[0.04] dark:border-zinc-100/70 dark:bg-white/[0.04] shadow-xs"
    >
      {draftRect && (
        <img
          src={image.dataUrl}
          alt=""
          aria-hidden="true"
          style={{ opacity: Math.max(0.2, Math.min(0.85, image.opacity * 0.72)) }}
          className="pointer-events-none w-full h-full object-fill select-none"
        />
      )}
      {/* Top Action Strip */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute -top-9 left-0 flex items-center gap-1 px-1.5 py-1 rounded-full tm-glass text-[11px] whitespace-nowrap"
      >
        <span className="inline-flex items-center gap-1 px-2 font-medium">
          <Move className="w-3 h-3 tm-muted" />
          <span>拖拽 · 角标缩放</span>
        </span>
        <button
          type="button"
          onClick={onFit}
          className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full hover:bg-[var(--tm-surface-subtle)] transition-colors"
        >
          <Maximize2 className="w-3 h-3" />
          <span>适应</span>
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 transition-colors"
        >
          <Trash2 className="w-3 h-3" />
          <span>删除</span>
        </button>
        <button
          type="button"
          data-testid="image-edit-done"
          onClick={onDone}
          className="inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-full tm-pill-active hover:opacity-90 font-medium transition-opacity"
        >
          <Check className="w-3 h-3" />
          <span>完成</span>
        </button>
      </div>

      {/* Bottom-Right Corner Resize Handle */}
      <div
        data-testid="image-resize-handle"
        onPointerDown={(e) => startGesture('resize', e)}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => endGesture(e, false)}
        onPointerCancel={(e) => endGesture(e, true)}
        className="absolute -right-2 -bottom-2 w-4 h-4 rounded-full border-2 border-[var(--tm-paper)] bg-[var(--tm-accent)] shadow-md cursor-nwse-resize"
      />
    </div>
  );
}
