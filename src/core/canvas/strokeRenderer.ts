import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type {
  BoundingBox,
  CanvasShapeData,
  PaperBackground,
  Stroke,
  StrokePoint,
  StrokeStyle,
  TextAnnotationData,
  ThemeMode,
} from './types.ts';

const strokePathCache = new WeakMap<Stroke, Path2D>();

export function getStrokeOptions(
  style: StrokeStyle,
  pointCount: number,
  isComplete: boolean,
): StrokeOptions {
  if (style.tool === 'highlighter') {
    return {
      size: style.size,
      thinning: 0.14,
      smoothing: 0.6,
      streamline: 0.55,
      simulatePressure: false,
      start: {
        cap: true,
        taper: 0,
      },
      end: {
        cap: true,
        taper: 0,
      },
      last: isComplete,
    };
  }

  const allowTaper = pointCount > 2;
  return {
    size: style.size,
    thinning: 0.62,
    smoothing: 0.5,
    streamline: 0.45,
    simulatePressure: false,
    easing: (t: number) => t,
    start: {
      cap: true,
      taper: allowTaper ? Math.min(style.size * 2.1, 18) : 0,
    },
    end: {
      cap: true,
      taper: allowTaper ? Math.min(style.size * 2.4, 22) : 0,
    },
    last: isComplete,
  };
}

export function computeStrokeOutline(
  points: readonly StrokePoint[],
  style: StrokeStyle,
  isComplete: boolean,
): number[][] {
  if (points.length === 0) {
    return [];
  }
  const inputPoints = points.map((p) => [p.x, p.y, p.pressure]);
  return getStroke(inputPoints, getStrokeOptions(style, points.length, isComplete));
}

export function getSvgPathFromOutline(outline: readonly number[][]): string {
  if (outline.length === 0) {
    return '';
  }

  const first = outline[0];
  if (!first || first[0] === undefined || first[1] === undefined) {
    return '';
  }

  const parts: Array<string | number> = ['M', first[0], first[1], 'Q'];
  for (let i = 0; i < outline.length; i += 1) {
    const curr = outline[i];
    const next = outline[(i + 1) % outline.length];
    if (!curr || !next) {
      continue;
    }
    const x0 = curr[0];
    const y0 = curr[1];
    const x1 = next[0];
    const y1 = next[1];
    if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined) {
      continue;
    }
    parts.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  parts.push('Z');
  return parts.join(' ');
}

export function buildPath2DFromOutline(outline: readonly number[][]): Path2D {
  const path = new Path2D();
  if (outline.length === 0) {
    return path;
  }

  const first = outline[0];
  if (!first || first[0] === undefined || first[1] === undefined) {
    return path;
  }

  path.moveTo(first[0], first[1]);
  for (let i = 0; i < outline.length; i += 1) {
    const curr = outline[i];
    const next = outline[(i + 1) % outline.length];
    if (!curr || !next) {
      continue;
    }
    const x0 = curr[0];
    const y0 = curr[1];
    const x1 = next[0];
    const y1 = next[1];
    if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined) {
      continue;
    }
    path.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  path.closePath();
  return path;
}

export function getStrokePath2D(stroke: Stroke): Path2D {
  const cached = strokePathCache.get(stroke);
  if (cached) {
    return cached;
  }

  const outline = computeStrokeOutline(stroke.points, stroke.style, true);
  const path = buildPath2DFromOutline(outline);
  strokePathCache.set(stroke, path);
  return path;
}

export function drawTextAnnotationToContext(
  ctx: CanvasRenderingContext2D,
  ann: TextAnnotationData,
  theme: ThemeMode,
): void {
  const align = ann.align ?? 'center';
  const lines = ann.text.split(/\r?\n/);
  const lineHeight = Math.max(14, ann.fontSize * 1.32);

  ctx.save();
  ctx.font =
    align === 'left'
      ? `500 ${ann.fontSize}px "Inter", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`
      : `600 ${ann.fontSize}px "Segoe Print", "KaiTi", "STKaiti", "PingFang SC", cursive, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = align === 'left' ? 'top' : 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2.5, Math.round(ann.fontSize * 0.18));
  ctx.strokeStyle = PAPER_THEMES[theme].fill;
  ctx.fillStyle = resolveStrokeDisplayColor(ann.color, theme);

  const startOffset = align === 'left' ? 0 : -((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    const drawY = ann.y + startOffset + idx * lineHeight;
    if (align === 'center') {
      ctx.strokeText(line, ann.x, drawY);
    }
    ctx.fillText(line, ann.x, drawY);
  });
  ctx.restore();
}

export function drawShapeObjectToContext(
  ctx: CanvasRenderingContext2D,
  shape: CanvasShapeData,
  style: StrokeStyle,
  theme: ThemeMode,
): void {
  const displayColor = resolveStrokeDisplayColor(style.color, theme);
  const strokeWidth = Math.max(1, style.size);

  ctx.save();
  ctx.strokeStyle = displayColor;
  ctx.fillStyle = displayColor;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = style.opacity;

  if (shape.kind === 'rect') {
    const x = Math.min(shape.x, shape.x + shape.width);
    const y = Math.min(shape.y, shape.y + shape.height);
    const w = Math.abs(shape.width);
    const h = Math.abs(shape.height);
    const r = Math.min(4, w * 0.15, h * 0.15);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function' && r >= 1) {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    if (shape.filled) {
      ctx.save();
      ctx.globalAlpha = style.opacity * 0.12;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (shape.kind === 'ellipse') {
    const x = Math.min(shape.x, shape.x + shape.width);
    const y = Math.min(shape.y, shape.y + shape.height);
    const w = Math.abs(shape.width);
    const h = Math.abs(shape.height);
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
    if (shape.filled) {
      ctx.save();
      ctx.globalAlpha = style.opacity * 0.12;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  const x1 = shape.x;
  const y1 = shape.y;
  const x2 = shape.x + shape.width;
  const y2 = shape.y + shape.height;

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  if (shape.kind === 'arrow') {
    const len = Math.hypot(shape.width, shape.height);
    if (len >= 6) {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(10, Math.min(28, strokeWidth * 3.2));
      const wingAngle = (27 * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(
        x2 - headLen * Math.cos(angle - wingAngle),
        y2 - headLen * Math.sin(angle - wingAngle),
      );
      ctx.lineTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + wingAngle),
        y2 - headLen * Math.sin(angle + wingAngle),
      );
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function drawMarqueeSelectionRect(
  ctx: CanvasRenderingContext2D,
  box: BoundingBox,
  theme: ThemeMode,
): void {
  const x = Math.min(box.minX, box.maxX);
  const y = Math.min(box.minY, box.maxY);
  const w = Math.abs(box.maxX - box.minX);
  const h = Math.abs(box.maxY - box.minY);
  if (w < 2 || h < 2) return;

  ctx.save();
  ctx.fillStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.06)' : 'rgba(24, 24, 27, 0.05)';
  ctx.strokeStyle = theme === 'dark' ? 'rgba(244, 244, 245, 0.55)' : 'rgba(24, 24, 27, 0.45)';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 3]);
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

export function drawStrokeToContext(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  theme: ThemeMode,
): void {
  if (stroke.textAnnotation) {
    drawTextAnnotationToContext(ctx, stroke.textAnnotation, theme);
    return;
  }

  if (stroke.shape) {
    drawShapeObjectToContext(ctx, stroke.shape, stroke.style, theme);
    return;
  }

  if (stroke.points.length === 0) {
    return;
  }

  const path = getStrokePath2D(stroke);
  drawStyledPath(ctx, path, stroke.style, theme);
}

export function drawLiveStrokeToContext(
  ctx: CanvasRenderingContext2D,
  points: readonly StrokePoint[],
  style: StrokeStyle,
  theme: ThemeMode,
): void {
  if (points.length === 0) {
    return;
  }
  const outline = computeStrokeOutline(points, style, false);
  const path = buildPath2DFromOutline(outline);
  drawStyledPath(ctx, path, style, theme);
}

export function resolveStrokeDisplayColor(color: string, theme: ThemeMode): string {
  const normalized = color.toLowerCase();
  if (theme === 'dark' && normalized === '#18181b') {
    return '#f4f4f5';
  }
  if (theme === 'light' && normalized === '#f4f4f5') {
    return '#18181b';
  }
  return color;
}

/**
 * Picks high-contrast foreground numeral/label ink (`#18181b` or `#ffffff`) for a hex badge background.
 */
export function pickContrastingInkColor(hexColor: string): '#18181b' | '#ffffff' {
  const clean = hexColor.trim().replace(/^#/, '');
  let r = 0;
  let g = 0;
  let b = 0;
  if (clean.length === 3 || clean.length === 4) {
    r = parseInt(clean[0]! + clean[0]!, 16);
    g = parseInt(clean[1]! + clean[1]!, 16);
    b = parseInt(clean[2]! + clean[2]!, 16);
  } else if (clean.length === 6 || clean.length === 8) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  } else {
    return '#ffffff';
  }
  if (![r, g, b].every(Number.isFinite)) {
    return '#ffffff';
  }
  const linearize = (ch: number): number => {
    const s = ch / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
  return lum > 0.34 ? '#18181b' : '#ffffff';
}

function drawStyledPath(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  style: StrokeStyle,
  theme: ThemeMode,
): void {
  ctx.save();
  ctx.fillStyle = resolveStrokeDisplayColor(style.color, theme);
  if (style.tool === 'highlighter') {
    ctx.globalAlpha = theme === 'dark' ? Math.min(style.opacity, 0.28) : style.opacity;
  } else {
    ctx.globalAlpha = style.opacity;
  }
  ctx.fill(path);
  ctx.restore();
}

export function renderCommittedStrokes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes: readonly Stroke[],
  theme: ThemeMode,
  hiddenIds?: ReadonlySet<string>,
): void {
  ctx.clearRect(0, 0, width, height);
  for (const stroke of strokes) {
    if (hiddenIds?.has(stroke.id)) {
      continue;
    }
    drawStrokeToContext(ctx, stroke, theme);
  }
}

interface PaperThemeColors {
  readonly desk: string;
  readonly fill: string;
  readonly dot: string;
  readonly gridMinor: string;
  readonly gridMajor: string;
  readonly ruled: string;
}

export const PAPER_THEMES: Record<ThemeMode, PaperThemeColors> = {
  light: {
    desk: '#eae5dc',
    fill: '#f9f5ec',
    dot: '#c8c0b2',
    gridMinor: '#ede8dc',
    gridMajor: '#dfd8c8',
    ruled: '#e7e1d4',
  },
  dark: {
    desk: '#15171a',
    fill: '#1e2126',
    dot: '#353941',
    gridMinor: '#282c33',
    gridMajor: '#343942',
    ruled: '#2d323a',
  },
};

const DOT_PAPER_SPACING = 24;
const DOT_PAPER_RADIUS = 1.15;
const dotTileCache: Partial<Record<ThemeMode, HTMLCanvasElement>> = {};
const dotPatternByContext = new WeakMap<
  CanvasRenderingContext2D,
  Partial<Record<ThemeMode, CanvasPattern | null>>
>();

function getOrCreateDotPaperPattern(
  ctx: CanvasRenderingContext2D,
  theme: ThemeMode,
): CanvasPattern | null {
  if (typeof document === 'undefined' || typeof ctx.createPattern !== 'function') {
    return null;
  }
  let themePatterns = dotPatternByContext.get(ctx);
  const existing = themePatterns?.[theme];
  if (existing !== undefined) {
    return existing;
  }

  let tile = dotTileCache[theme];
  if (!tile) {
    tile = document.createElement('canvas');
    tile.width = DOT_PAPER_SPACING;
    tile.height = DOT_PAPER_SPACING;
    const tileCtx = tile.getContext('2d');
    if (tileCtx) {
      tileCtx.fillStyle = PAPER_THEMES[theme].dot;
      tileCtx.beginPath();
      tileCtx.arc(
        DOT_PAPER_SPACING / 2,
        DOT_PAPER_SPACING / 2,
        DOT_PAPER_RADIUS,
        0,
        Math.PI * 2,
      );
      tileCtx.fill();
      dotTileCache[theme] = tile;
    }
  }

  let pattern: CanvasPattern | null = null;
  try {
    pattern = ctx.createPattern(tile, 'repeat');
  } catch {
    pattern = null;
  }

  if (!themePatterns) {
    themePatterns = {};
    dotPatternByContext.set(ctx, themePatterns);
  }
  themePatterns[theme] = pattern;
  return pattern;
}

export function drawPaperBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  background: PaperBackground,
  theme: ThemeMode,
): void {
  const palette = PAPER_THEMES[theme];
  ctx.save();
  ctx.fillStyle = palette.fill;
  ctx.fillRect(0, 0, width, height);

  if (background === 'blank') {
    ctx.restore();
    return;
  }

  if (background === 'dots') {
    const pattern = getOrCreateDotPaperPattern(ctx, theme);
    if (pattern) {
      const half = DOT_PAPER_SPACING / 2;
      const fillW = Math.max(0, width - half - DOT_PAPER_RADIUS - 0.5);
      const fillH = Math.max(0, height - half - DOT_PAPER_RADIUS - 0.5);
      if (fillW > 0 && fillH > 0) {
        ctx.translate(half, half);
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, fillW, fillH);
      }
      ctx.restore();
      return;
    }

    // Fallback for headless canvas mocks lacking createPattern
    ctx.fillStyle = palette.dot;
    for (let y = DOT_PAPER_SPACING; y < height; y += DOT_PAPER_SPACING) {
      for (let x = DOT_PAPER_SPACING; x < width; x += DOT_PAPER_SPACING) {
        ctx.beginPath();
        ctx.arc(x, y, DOT_PAPER_RADIUS, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (background === 'grid') {
    const minorStep = 28;
    const majorEvery = 5;

    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.gridMinor;
    ctx.beginPath();
    for (let i = 1, x = minorStep; x < width; i += 1, x += minorStep) {
      if (i % majorEvery === 0) continue;
      const aligned = Math.floor(x) + 0.5;
      ctx.moveTo(aligned, 0);
      ctx.lineTo(aligned, height);
    }
    for (let i = 1, y = minorStep; y < height; i += 1, y += minorStep) {
      if (i % majorEvery === 0) continue;
      const aligned = Math.floor(y) + 0.5;
      ctx.moveTo(0, aligned);
      ctx.lineTo(width, aligned);
    }
    ctx.stroke();

    ctx.strokeStyle = palette.gridMajor;
    ctx.beginPath();
    const majorStep = minorStep * majorEvery;
    for (let x = majorStep; x < width; x += majorStep) {
      const aligned = Math.floor(x) + 0.5;
      ctx.moveTo(aligned, 0);
      ctx.lineTo(aligned, height);
    }
    for (let y = majorStep; y < height; y += majorStep) {
      const aligned = Math.floor(y) + 0.5;
      ctx.moveTo(0, aligned);
      ctx.lineTo(width, aligned);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Ruled paper
  const lineStep = 34;
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.ruled;
  ctx.beginPath();
  for (let y = lineStep; y < height; y += lineStep) {
    const aligned = Math.floor(y) + 0.5;
    ctx.moveTo(0, aligned);
    ctx.lineTo(width, aligned);
  }
  ctx.stroke();
  ctx.restore();
}
