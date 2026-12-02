import { useRef } from 'react';
import { Copy, Minus, Pencil, Plus, Square, Trash2 } from 'lucide-react';
import {
  DARK_INK_PALETTE,
  LIGHT_INK_PALETTE,
  computeObjectBoundingBox,
  getSelectionBounds,
  pageToScreen,
  resizeStrokeObject,
  translateStrokeObject,
  updateLineEndpointStroke,
  type BoundingBox,
  type Stroke,
  type ThemeMode,
  type ViewportState,
} from '../core/canvas/index.ts';

type ResizeHandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type DragKind = 'move' | ResizeHandleId | 'line-start' | 'line-end';

const BOX_HANDLES: ReadonlyArray<{
  readonly id: ResizeHandleId;
  readonly cursor: string;
  readonly getPos: (box: { left: number; top: number; width: number; height: number }) => {
    x: number;
    y: number;
  };
}> = [
  { id: 'nw', cursor: 'nwse-resize', getPos: (b) => ({ x: b.left, y: b.top }) },
  { id: 'n', cursor: 'ns-resize', getPos: (b) => ({ x: b.left + b.width / 2, y: b.top }) },
  { id: 'ne', cursor: 'nesw-resize', getPos: (b) => ({ x: b.left + b.width, y: b.top }) },
  { id: 'e', cursor: 'ew-resize', getPos: (b) => ({ x: b.left + b.width, y: b.top + b.height / 2 }) },
  { id: 'se', cursor: 'nwse-resize', getPos: (b) => ({ x: b.left + b.width, y: b.top + b.height }) },
  { id: 's', cursor: 'ns-resize', getPos: (b) => ({ x: b.left + b.width / 2, y: b.top + b.height }) },
  { id: 'sw', cursor: 'nesw-resize', getPos: (b) => ({ x: b.left, y: b.top + b.height }) },
  { id: 'w', cursor: 'ew-resize', getPos: (b) => ({ x: b.left, y: b.top + b.height / 2 }) },
];

export interface CanvasSelectionOverlayProps {
  readonly selectedStrokes: readonly Stroke[];
  readonly viewport: ViewportState;
  readonly theme: ThemeMode;
  readonly onPreviewTransforms: (overrides: ReadonlyMap<string, Stroke> | null) => void;
  readonly onCommitTransforms: (updatedStrokes: readonly Stroke[], label: string) => void;
  readonly onDuplicateSelected: () => void;
  readonly onDeleteSelected: () => void;
  readonly onEditTextStroke: (stroke: Stroke) => void;
}

function computeResizedBoundingBox(
  origin: BoundingBox,
  handle: ResizeHandleId,
  dx: number,
  dy: number,
  keepAspect: boolean,
): BoundingBox {
  let minX = origin.minX;
  let minY = origin.minY;
  let maxX = origin.maxX;
  let maxY = origin.maxY;

  if (handle.includes('w')) minX = Math.min(origin.maxX - 12, origin.minX + dx);
  if (handle.includes('e')) maxX = Math.max(origin.minX + 12, origin.maxX + dx);
  if (handle.includes('n')) minY = Math.min(origin.maxY - 12, origin.minY + dy);
  if (handle.includes('s')) maxY = Math.max(origin.minY + 12, origin.maxY + dy);

  const isCorner = handle.length === 2;
  if (keepAspect && isCorner) {
    const origW = Math.max(12, origin.maxX - origin.minX);
    const origH = Math.max(12, origin.maxY - origin.minY);
    const aspect = origW / origH;
    const rawW = maxX - minX;
    const rawH = maxY - minY;
    if (rawW / origW >= rawH / origH) {
      const targetH = Math.max(12, rawW / aspect);
      if (handle.includes('n')) minY = maxY - targetH;
      else maxY = minY + targetH;
    } else {
      const targetW = Math.max(12, rawH * aspect);
      if (handle.includes('w')) minX = maxX - targetW;
      else maxX = minX + targetW;
    }
  }

  return { minX, minY, maxX, maxY };
}

export function CanvasSelectionOverlay({
  selectedStrokes,
  viewport,
  theme,
  onPreviewTransforms,
  onCommitTransforms,
  onDuplicateSelected,
  onDeleteSelected,
  onEditTextStroke,
}: CanvasSelectionOverlayProps) {
  const dragRef = useRef<{
    readonly kind: DragKind;
    readonly pointerId: number;
    readonly startClientX: number;
    readonly startClientY: number;
    readonly originBox: BoundingBox;
    readonly baselineStrokes: readonly Stroke[];
    latestUpdated: readonly Stroke[];
  } | null>(null);

  if (selectedStrokes.length === 0) {
    return null;
  }

  const bounds = getSelectionBounds(selectedStrokes);
  if (!bounds) {
    return null;
  }

  const singleStroke = selectedStrokes.length === 1 ? selectedStrokes[0] : null;
  const isSingleLineOrArrow =
    singleStroke?.shape?.kind === 'line' || singleStroke?.shape?.kind === 'arrow';
  const isSingleText = Boolean(singleStroke?.textAnnotation);
  const hasBoxShapes = selectedStrokes.some(
    (s) => s.shape?.kind === 'rect' || s.shape?.kind === 'ellipse',
  );
  const allFilled = hasBoxShapes && selectedStrokes.every((s) => !s.shape || Boolean(s.shape.filled));

  const topLeftScreen = pageToScreen(bounds.minX, bounds.minY, viewport);
  const bottomRightScreen = pageToScreen(bounds.maxX, bounds.maxY, viewport);
  const screenBox = {
    left: topLeftScreen.x,
    top: topLeftScreen.y,
    width: Math.max(12, bottomRightScreen.x - topLeftScreen.x),
    height: Math.max(12, bottomRightScreen.y - topLeftScreen.y),
  };

  const lineStartScreen =
    isSingleLineOrArrow && singleStroke?.shape
      ? pageToScreen(singleStroke.shape.x, singleStroke.shape.y, viewport)
      : null;
  const lineEndScreen =
    isSingleLineOrArrow && singleStroke?.shape
      ? pageToScreen(
          singleStroke.shape.x + singleStroke.shape.width,
          singleStroke.shape.y + singleStroke.shape.height,
          viewport,
        )
      : null;

  const startDrag = (kind: DragKind, event: React.PointerEvent<HTMLElement>) => {
    event.stopPropagation();
    event.preventDefault();
    dragRef.current = {
      kind,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originBox: bounds,
      baselineStrokes: selectedStrokes,
      latestUpdated: selectedStrokes,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic environments without pointer capture
    }
  };

  const handleDragMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();

    const dx = (event.clientX - drag.startClientX) / Math.max(0.1, viewport.scale);
    const dy = (event.clientY - drag.startClientY) / Math.max(0.1, viewport.scale);

    let updated: Stroke[];
    if (drag.kind === 'move') {
      updated = drag.baselineStrokes.map((s) => translateStrokeObject(s, dx, dy));
    } else if (drag.kind === 'line-start' || drag.kind === 'line-end') {
      const base = drag.baselineStrokes[0];
      if (!base?.shape) return;
      const basePt =
        drag.kind === 'line-start'
          ? { x: base.shape.x + dx, y: base.shape.y + dy }
          : { x: base.shape.x + base.shape.width + dx, y: base.shape.y + base.shape.height + dy };
      updated = [
        updateLineEndpointStroke(
          base,
          drag.kind === 'line-start' ? 'start' : 'end',
          basePt,
          event.shiftKey,
        ),
      ];
    } else {
      const nextBox = computeResizedBoundingBox(
        drag.originBox,
        drag.kind,
        dx,
        dy,
        event.shiftKey,
      );
      updated = drag.baselineStrokes.map((s) => resizeStrokeObject(s, drag.originBox, nextBox));
    }

    drag.latestUpdated = updated;
    const previewMap = new Map<string, Stroke>();
    for (const s of updated) {
      previewMap.set(s.id, s);
    }
    onPreviewTransforms(previewMap);
  };

  const endDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    event.stopPropagation();

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore
    }

    onPreviewTransforms(null);
    const movedDistance = Math.hypot(
      event.clientX - drag.startClientX,
      event.clientY - drag.startClientY,
    );
    if (movedDistance >= 2) {
      const label = drag.kind === 'move' ? 'Move objects' : 'Resize objects';
      onCommitTransforms(drag.latestUpdated, label);
    }
  };

  const swatches = (theme === 'dark' ? DARK_INK_PALETTE : LIGHT_INK_PALETTE).slice(0, 4);
  const activeColor = selectedStrokes[0]?.textAnnotation?.color ?? selectedStrokes[0]?.style.color ?? '';

  const applyColor = (color: string) => {
    const updated = selectedStrokes.map((s) => {
      if (s.textAnnotation) {
        const next: Stroke = {
          ...s,
          style: { ...s.style, color },
          textAnnotation: { ...s.textAnnotation, color },
        };
        return { ...next, bbox: computeObjectBoundingBox(next) };
      }
      return {
        ...s,
        style: { ...s.style, color },
      };
    });
    onCommitTransforms(updated, 'Recolor objects');
  };

  const adjustSize = (delta: number) => {
    const updated = selectedStrokes.map((s) => {
      if (s.textAnnotation) {
        const nextFont = Math.max(12, Math.min(72, s.textAnnotation.fontSize + delta * 2));
        const next: Stroke = {
          ...s,
          textAnnotation: { ...s.textAnnotation, fontSize: nextFont },
        };
        return { ...next, bbox: computeObjectBoundingBox(next) };
      }
      const nextSize = Math.max(1.5, Math.min(36, s.style.size + delta));
      const next: Stroke = {
        ...s,
        style: { ...s.style, size: nextSize },
      };
      return { ...next, bbox: computeObjectBoundingBox(next) };
    });
    onCommitTransforms(updated, 'Adjust size');
  };

  const toggleFill = () => {
    const targetFill = !allFilled;
    const updated = selectedStrokes.map((s) => {
      if (!s.shape || (s.shape.kind !== 'rect' && s.shape.kind !== 'ellipse')) return s;
      return {
        ...s,
        shape: { ...s.shape, filled: targetFill },
      };
    });
    onCommitTransforms(updated, 'Toggle shape fill');
  };

  const barLeft = Math.max(12, screenBox.left + screenBox.width / 2);
  const showBarBelow = screenBox.top < 78;

  return (
    <div
      data-testid="selection-overlay"
      className="pointer-events-none fixed inset-0 z-20"
    >
      {/* Contextual Mini Action Bar above/below selection */}
      <div
        data-testid="selection-action-bar"
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          left: barLeft,
          top: showBarBelow ? screenBox.top + screenBox.height + 10 : screenBox.top - 44,
          transform: 'translateX(-50%)',
        }}
        className="pointer-events-auto absolute flex items-center gap-1 px-2 py-1 rounded-full tm-glass whitespace-nowrap"
      >
        <div className="flex items-center gap-1 pr-1">
          {swatches.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`设置颜色 ${swatch}`}
              onClick={() => applyColor(swatch)}
              className={`w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/20 transition-transform ${
                activeColor.toLowerCase() === swatch.toLowerCase() ? 'scale-125 ring-1 ring-zinc-900 dark:ring-zinc-100' : 'hover:scale-110'
              }`}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>

        <div className="w-px h-3.5 bg-[var(--tm-border)]" />

        {hasBoxShapes && (
          <button
            type="button"
            data-testid="selection-toggle-fill"
            title={allFilled ? '切换为空心描边' : '切换为半透明填充'}
            onClick={toggleFill}
            className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors ${
              allFilled
                ? 'tm-pill-active'
                : 'hover:bg-[var(--tm-surface-subtle)]'
            }`}
          >
            <Square className="w-3 h-3" fill={allFilled ? 'currentColor' : 'none'} />
          </button>
        )}

        <button
          type="button"
          title="减小尺寸 / 字号"
          aria-label="减小尺寸"
          onClick={() => adjustSize(-1)}
          className="w-6 h-6 rounded-lg flex items-center justify-center hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.08]"
        >
          <Minus className="w-3 h-3" />
        </button>
        <button
          type="button"
          title="增大尺寸 / 字号"
          aria-label="增大尺寸"
          onClick={() => adjustSize(1)}
          className="w-6 h-6 rounded-lg flex items-center justify-center hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.08]"
        >
          <Plus className="w-3 h-3" />
        </button>

        {isSingleText && singleStroke && (
          <button
            type="button"
            data-testid="selection-edit-text"
            title="编辑文字内容 (或双击文字)"
            onClick={() => onEditTextStroke(singleStroke)}
            className="w-6 h-6 rounded-lg flex items-center justify-center hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.08]"
          >
            <Pencil className="w-3 h-3" />
          </button>
        )}

        <div className="w-px h-3.5 bg-[var(--tm-border)]" />

        <button
          type="button"
          data-testid="selection-duplicate"
          title="复制 (Ctrl+D)"
          aria-label="复制选中对象"
          onClick={onDuplicateSelected}
          className="w-6 h-6 rounded-lg flex items-center justify-center hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.08]"
        >
          <Copy className="w-3 h-3" />
        </button>

        <button
          type="button"
          data-testid="selection-delete"
          title="删除 (Delete / Backspace)"
          aria-label="删除选中对象"
          onClick={onDeleteSelected}
          className="w-6 h-6 rounded-lg flex items-center justify-center text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>

      {/* Bounding Box Move Frame (with Double-Click support for text) */}
      <div
        data-testid="selection-box"
        onPointerDown={(e) => startDrag('move', e)}
        onPointerMove={handleDragMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={(e) => {
          if (isSingleText && singleStroke) {
            e.stopPropagation();
            onEditTextStroke(singleStroke);
          }
        }}
        style={{
          left: screenBox.left,
          top: screenBox.top,
          width: screenBox.width,
          height: screenBox.height,
        }}
        className={`pointer-events-auto absolute cursor-move ${
          isSingleLineOrArrow
            ? 'border border-dashed border-zinc-900/25 dark:border-zinc-100/25'
            : 'border border-zinc-900/75 dark:border-zinc-100/75'
        }`}
      />

      {/* Handles: 2 Endpoint Handles for Line/Arrow OR 8 Box Handles */}
      {isSingleLineOrArrow && lineStartScreen && lineEndScreen ? (
        <>
          <div
            data-testid="selection-handle-start"
            onPointerDown={(e) => startDrag('line-start', e)}
            onPointerMove={handleDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            style={{
              left: lineStartScreen.x - 5,
              top: lineStartScreen.y - 5,
            }}
            className="pointer-events-auto absolute w-2.5 h-2.5 rounded-full bg-[var(--tm-paper)] border-[1.5px] border-[var(--tm-ink)] shadow-xs cursor-crosshair"
          />
          <div
            data-testid="selection-handle-end"
            onPointerDown={(e) => startDrag('line-end', e)}
            onPointerMove={handleDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            style={{
              left: lineEndScreen.x - 5,
              top: lineEndScreen.y - 5,
            }}
            className="pointer-events-auto absolute w-2.5 h-2.5 rounded-full bg-[var(--tm-paper)] border-[1.5px] border-[var(--tm-ink)] shadow-xs cursor-crosshair"
          />
        </>
      ) : (
        BOX_HANDLES.map((h) => {
          const pos = h.getPos(screenBox);
          return (
            <div
              key={h.id}
              data-testid={`selection-handle-${h.id}`}
              onPointerDown={(e) => startDrag(h.id, e)}
              onPointerMove={handleDragMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{
                left: pos.x - 4,
                top: pos.y - 4,
                cursor: h.cursor,
              }}
              className="pointer-events-auto absolute w-2 h-2 rounded-[2px] bg-[var(--tm-paper)] border border-[var(--tm-ink)] shadow-xs"
            />
          );
        })
      )}
    </div>
  );
}
