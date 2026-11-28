import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type { PaperBackground, Stroke, StrokePoint, StrokeStyle, ThemeMode } from './types.ts';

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

export function drawStrokeToContext(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  theme: ThemeMode,
): void {
  if (stroke.textAnnotation) {
    const ann = stroke.textAnnotation;
    ctx.save();
    ctx.font = `600 ${ann.fontSize}px "Segoe Print", "KaiTi", "STKaiti", "PingFang SC", cursive, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, Math.round(ann.fontSize * 0.2));
    ctx.strokeStyle = theme === 'dark' ? '#0f1117' : '#fafaf9';
    ctx.strokeText(ann.text, ann.x, ann.y);
    ctx.fillStyle = resolveStrokeDisplayColor(ann.color, theme);
    ctx.fillText(ann.text, ann.x, ann.y);
    ctx.restore();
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
  readonly fill: string;
  readonly dot: string;
  readonly gridMinor: string;
  readonly gridMajor: string;
  readonly ruled: string;
}

const PAPER_THEMES: Record<ThemeMode, PaperThemeColors> = {
  light: {
    fill: '#fafaf9',
    dot: '#cbd5e1',
    gridMinor: '#ececef',
    gridMajor: '#dcdce2',
    ruled: '#e4e4e7',
  },
  dark: {
    fill: '#0f1117',
    dot: '#2b3140',
    gridMinor: '#191d27',
    gridMajor: '#242a38',
    ruled: '#202634',
  },
};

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
    const spacing = 24;
    const radius = 1.15;
    ctx.fillStyle = palette.dot;
    for (let y = spacing; y < height; y += spacing) {
      for (let x = spacing; x < width; x += spacing) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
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
