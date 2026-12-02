import { Lightbulb, Sparkles, X } from 'lucide-react';
import type { Point, ViewportState } from '../core/canvas/index.ts';
import { computeFocusPopoverPosition, type InkFocusSelection } from '../core/vision/index.ts';

export interface InkFocusOverlayProps {
  readonly focusDraftPoints: readonly Point[];
  readonly focusSelection: InkFocusSelection | null;
  readonly viewport: ViewportState;
  readonly viewportSize: { readonly width: number; readonly height: number };
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly onSelectAction: (mode: 'socratic' | 'standard') => void;
  readonly onCancelSelection: () => void;
}

/**
 * Transient Ink-as-Prompt focus lasso overlay (never persisted to IndexedDB)
 * plus overflow-safe zero-typing action pill anchored around the lasso bounds.
 */
export function InkFocusOverlay({
  focusDraftPoints,
  focusSelection,
  viewport,
  viewportSize,
  pageWidth,
  pageHeight,
  onSelectAction,
  onCancelSelection,
}: InkFocusOverlayProps) {
  const activeLassoPoints =
    focusDraftPoints.length > 1
      ? focusDraftPoints
      : focusSelection
        ? focusSelection.points
        : [];
  const activeLassoPolyline =
    activeLassoPoints.length > 1
      ? activeLassoPoints.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
      : '';

  const focusPopoverPos = focusSelection
    ? computeFocusPopoverPosition(
        focusSelection.bounds,
        viewport,
        viewportSize.width,
        viewportSize.height,
        356,
        48,
      )
    : null;

  const inverseScale = Math.max(0.5, viewport.scale);

  return (
    <>
      {activeLassoPolyline && (
        <svg
          data-testid="ink-focus-layer"
          aria-hidden="true"
          viewBox={`0 0 ${Math.max(1, viewportSize.width)} ${Math.max(1, viewportSize.height)}`}
          className="pointer-events-none absolute inset-0 w-full h-full z-20 overflow-hidden"
        >
          <defs>
            <clipPath id="ink-focus-page-clip">
              <rect x={0} y={0} width={Math.max(1, pageWidth)} height={Math.max(1, pageHeight)} />
            </clipPath>
          </defs>
          <g transform={`translate(${viewport.offsetX} ${viewport.offsetY}) scale(${viewport.scale})`}>
            <g clipPath="url(#ink-focus-page-clip)">
              {focusSelection ? (
                <polygon
                  points={activeLassoPolyline}
                  fill="rgba(71, 98, 87, 0.08)"
                  stroke="#6b8a7d"
                  strokeOpacity={0.32}
                  strokeWidth={7 / inverseScale}
                  strokeLinejoin="round"
                />
              ) : (
                <polyline
                  points={activeLassoPolyline}
                  fill="none"
                  stroke="#6b8a7d"
                  strokeOpacity={0.32}
                  strokeWidth={7 / inverseScale}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {focusSelection ? (
                <polygon
                  points={activeLassoPolyline}
                  fill="none"
                  stroke="#476257"
                  strokeWidth={2 / inverseScale}
                  strokeDasharray={`${8 / inverseScale} ${5 / inverseScale}`}
                  strokeLinejoin="round"
                  className="tracemind-focus-marching"
                  style={{ filter: 'drop-shadow(0 0 4px rgba(71, 98, 87, 0.35))' }}
                />
              ) : (
                <polyline
                  points={activeLassoPolyline}
                  fill="none"
                  stroke="#476257"
                  strokeWidth={2 / inverseScale}
                  strokeDasharray={`${8 / inverseScale} ${5 / inverseScale}`}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ filter: 'drop-shadow(0 0 4px rgba(71, 98, 87, 0.35))' }}
                />
              )}
            </g>
          </g>
        </svg>
      )}

      {focusSelection && focusPopoverPos && (
        <div
          data-testid="ink-focus-action-bar"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: focusPopoverPos.left,
            top: focusPopoverPos.top,
          }}
          className="fixed z-40 flex items-center gap-1 p-1 rounded-full tm-glass"
        >
          <span className="inline-flex items-center px-2.5 py-1 rounded-full tm-studio-badge text-[11px] font-mono font-medium shrink-0">
            <span>{focusSelection.gridRangeLabel}</span>
          </span>

          <button
            type="button"
            data-testid="focus-action-socratic"
            title="围绕圈选区域给出启发提示"
            onClick={() => onSelectAction('socratic')}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full tm-pill-active text-[11px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <Lightbulb className="w-3 h-3 shrink-0" />
            <span>苏格拉底启发</span>
          </button>

          <button
            type="button"
            data-testid="focus-action-direct"
            title="直接对该区域解析与标注"
            onClick={() => onSelectAction('standard')}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-[11px] font-medium transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3 text-[var(--tm-studio)] shrink-0" />
            <span>直接局部解析</span>
          </button>

          <button
            type="button"
            data-testid="focus-action-cancel"
            title="取消圈选"
            aria-label="取消圈选"
            onClick={onCancelSelection}
            className="inline-flex items-center justify-center w-7 h-7 rounded-full tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)] transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
