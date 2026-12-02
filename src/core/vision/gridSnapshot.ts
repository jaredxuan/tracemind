import {
  drawDecodedImagesToContext,
  type DecodedDrawableImage,
} from '../canvas/imageUtils.ts';
import { drawStrokeToContext } from '../canvas/strokeRenderer.ts';
import type { BoundingBox, Stroke, ThemeMode } from '../canvas/types.ts';

export const GRID_COLS = 10;
export const GRID_ROWS = 10;
export const GRID_COLUMN_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;

export interface GridTick {
  readonly index: number;
  readonly label: string;
  readonly pixelOffset: number;
}

export interface GridCell {
  readonly label: string;
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface GridMetrics {
  readonly width: number;
  readonly height: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly colTicks: readonly GridTick[];
  readonly rowTicks: readonly GridTick[];
  readonly cells: readonly GridCell[];
}

export interface GridFocusHighlight {
  readonly bounds: BoundingBox;
  readonly gridRangeLabel: string;
}

export interface CaptureGridSnapshotOptions {
  readonly width: number;
  readonly height: number;
  readonly strokes: readonly Stroke[];
  readonly referenceImages?: readonly DecodedDrawableImage[];
  readonly theme: ThemeMode;
  readonly focusHighlight?: GridFocusHighlight;
}

export interface GridSnapshotResult {
  readonly base64Data: string;
  readonly mimeType: 'image/png';
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
}

export function computeGridMetrics(width: number, height: number): GridMetrics {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const cellWidth = safeWidth / GRID_COLS;
  const cellHeight = safeHeight / GRID_ROWS;

  const colTicks: GridTick[] = GRID_COLUMN_LABELS.map((label, col) => ({
    index: col,
    label,
    pixelOffset: Math.round(col * cellWidth),
  }));

  const rowTicks: GridTick[] = Array.from({ length: GRID_ROWS }, (_, row) => ({
    index: row,
    label: String(row + 1),
    pixelOffset: Math.round(row * cellHeight),
  }));

  const cells: GridCell[] = [];
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let col = 0; col < GRID_COLS; col += 1) {
      const colLabel = GRID_COLUMN_LABELS[col] ?? String(col + 1);
      cells.push({
        label: `${colLabel}${row + 1}`,
        col,
        row,
        x: col * cellWidth,
        y: row * cellHeight,
        width: cellWidth,
        height: cellHeight,
      });
    }
  }

  return {
    width: safeWidth,
    height: safeHeight,
    cellWidth,
    cellHeight,
    colTicks,
    rowTicks,
    cells,
  };
}

export interface DrawGridOptions {
  readonly transparentBackground?: boolean;
}

export function drawReferenceRulerGrid(
  ctx: CanvasRenderingContext2D,
  metrics: GridMetrics,
  theme: ThemeMode,
  options?: DrawGridOptions,
): void {
  const { width, height, cellWidth, cellHeight, colTicks, rowTicks, cells } = metrics;

  const paperFill = theme === 'dark' ? '#1e2126' : '#f9f5ec';
  const minorGridStroke =
    theme === 'dark' ? 'rgba(129, 158, 145, 0.20)' : 'rgba(71, 98, 87, 0.16)';
  const centerAxisStroke =
    theme === 'dark' ? 'rgba(129, 158, 145, 0.36)' : 'rgba(71, 98, 87, 0.30)';
  const cellTextColor =
    theme === 'dark' ? 'rgba(234, 230, 223, 0.28)' : 'rgba(34, 32, 29, 0.28)';
  const rulerTextColor =
    theme === 'dark' ? 'rgba(234, 230, 223, 0.56)' : 'rgba(34, 32, 29, 0.56)';
  const badgeBg =
    theme === 'dark' ? 'rgba(30, 33, 38, 0.88)' : 'rgba(249, 245, 236, 0.88)';

  ctx.save();

  if (!options?.transparentBackground) {
    // Solid base paper fill for deterministic contrast in VLM vision encoding
    ctx.fillStyle = paperFill;
    ctx.fillRect(0, 0, width, height);
  }

  // 10x10 vertical & horizontal grid lines
  ctx.lineWidth = 1;
  for (let col = 1; col < GRID_COLS; col += 1) {
    const x = Math.floor(col * cellWidth) + 0.5;
    ctx.strokeStyle = col === 5 ? centerAxisStroke : minorGridStroke;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }

  for (let row = 1; row < GRID_ROWS; row += 1) {
    const y = Math.floor(row * cellHeight) + 0.5;
    ctx.strokeStyle = row === 5 ? centerAxisStroke : minorGridStroke;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Subtle cell coordinate labels (A1-J10)
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = cellTextColor;
  for (const cell of cells) {
    // Skip top/left corner overlay where pixel ruler ticks sit
    const offsetY = cell.row === 0 ? 18 : 4;
    const offsetX = cell.col === 0 ? 34 : 5;
    ctx.fillText(cell.label, cell.x + offsetX, cell.y + offsetY);
  }

  // Top pixel ruler ticks (A:0px ... J:xxxpx)
  ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillStyle = rulerTextColor;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  for (const tick of colTicks) {
    const x = Math.min(width - 44, tick.pixelOffset + (tick.index === 0 ? 34 : 4));
    ctx.fillText(`${tick.label}:${tick.pixelOffset}`, x, 4);
  }

  // Left pixel ruler ticks (1:0px ... 10:yyypx)
  for (const tick of rowTicks) {
    if (tick.index === 0) continue;
    const y = Math.min(height - 14, tick.pixelOffset + 4);
    ctx.fillText(`${tick.label}:${tick.pixelOffset}`, 4, y);
  }

  // Bottom-right canvas coordinate space badge
  const dimText = `${width}x${height}px`;
  const textMetrics = ctx.measureText(dimText);
  const badgeW = textMetrics.width + 12;
  const badgeH = 18;
  const badgeX = width - badgeW - 6;
  const badgeY = height - badgeH - 6;
  ctx.fillStyle = badgeBg;
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = rulerTextColor;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(dimText, width - 12, height - 9);

  ctx.restore();
}

/**
 * Composites user strokes onto a detached offscreen canvas overlaid with a faint 10x10
 * A1-J10 reference grid and pixel coordinate ruler, keeping the visible UI completely clean.
 */
export function captureGridSnapshot(options: CaptureGridSnapshotOptions): GridSnapshotResult {
  const metrics = computeGridMetrics(options.width, options.height);
  const offscreen = document.createElement('canvas');
  offscreen.width = metrics.width;
  offscreen.height = metrics.height;

  const ctx = offscreen.getContext('2d');
  if (!ctx) {
    throw new Error('无法创建离屏 2D 渲染上下文');
  }

  const hasRefImages = Boolean(
    options.referenceImages && options.referenceImages.length > 0,
  );
  if (hasRefImages && options.referenceImages) {
    ctx.fillStyle = options.theme === 'dark' ? '#1e2126' : '#f9f5ec';
    ctx.fillRect(0, 0, metrics.width, metrics.height);
    drawDecodedImagesToContext(ctx, options.referenceImages);
    drawReferenceRulerGrid(ctx, metrics, options.theme, {
      transparentBackground: true,
    });
  } else {
    drawReferenceRulerGrid(ctx, metrics, options.theme);
  }

  for (const stroke of options.strokes) {
    drawStrokeToContext(ctx, stroke, options.theme);
  }

  // Spotlight the user's temporary Ink-as-Prompt lasso box cleanly on the offscreen VLM image
  if (options.focusHighlight) {
    const { bounds, gridRangeLabel } = options.focusHighlight;
    const fx = Math.max(2, bounds.minX);
    const fy = Math.max(2, bounds.minY);
    const fw = Math.max(12, Math.min(metrics.width - fx - 2, bounds.maxX - fx));
    const fh = Math.max(12, Math.min(metrics.height - fy - 2, bounds.maxY - fy));

    ctx.save();
    ctx.fillStyle = 'rgba(6, 182, 212, 0.08)';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 5]);
    ctx.strokeRect(fx, fy, fw, fh);

    const tagText = `FOCUS ${gridRangeLabel}`;
    ctx.setLineDash([]);
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const tagW = ctx.measureText(tagText).width + 12;
    const tagY = fy >= 22 ? fy - 20 : fy + 4;
    ctx.fillStyle = '#0891b2';
    ctx.fillRect(fx, tagY, tagW, 18);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(tagText, fx + 6, tagY + 9);
    ctx.restore();
  }

  const dataUrl = offscreen.toDataURL('image/png');
  const base64Data = dataUrl.replace(/^data:image\/png;base64,/, '');

  return {
    base64Data,
    mimeType: 'image/png',
    dataUrl,
    width: metrics.width,
    height: metrics.height,
    cols: GRID_COLS,
    rows: GRID_ROWS,
  };
}
