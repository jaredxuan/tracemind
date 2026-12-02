import { computeStrokeBoundingBox, hitTestStroke, pointToSegmentDistanceSq } from './eraser.ts';
import type {
  BoundingBox,
  CanvasShapeData,
  DrawTool,
  Point,
  ShapeKind,
  Stroke,
  StrokePoint,
  StrokeStyle,
  TextAnnotationData,
} from './types.ts';

export const SHAPE_TOOLS: readonly ShapeKind[] = ['rect', 'ellipse', 'line', 'arrow'];

export function isShapeTool(tool: DrawTool): tool is ShapeKind {
  return tool === 'rect' || tool === 'ellipse' || tool === 'line' || tool === 'arrow';
}

export function isBoxShape(kind: ShapeKind): boolean {
  return kind === 'rect' || kind === 'ellipse';
}

/**
 * Estimates axis-aligned bounding box for single or multi-line canvas text annotations.
 */
export function getTextAnnotationBounds(ann: TextAnnotationData): BoundingBox {
  const lines = ann.text.split(/\r?\n/);
  const lineHeight = Math.max(14, ann.fontSize * 1.32);
  let maxUnits = 1;
  for (const line of lines) {
    let units = 0;
    for (const ch of line) {
      units += ch.charCodeAt(0) > 0x2e80 ? 1.04 : 0.62;
    }
    if (units > maxUnits) {
      maxUnits = units;
    }
  }
  const width = Math.max(24, maxUnits * ann.fontSize + 8);
  const height = Math.max(lineHeight, lines.length * lineHeight + 4);
  const align = ann.align ?? 'center';
  if (align === 'left') {
    return {
      minX: ann.x - 4,
      minY: ann.y - 4,
      maxX: ann.x + width,
      maxY: ann.y + height,
    };
  }
  return {
    minX: ann.x - width / 2,
    minY: ann.y - height / 2,
    maxX: ann.x + width / 2,
    maxY: ann.y + height / 2,
  };
}

export function getShapePerimeterPoints(
  shape: CanvasShapeData,
  timestamp = Date.now(),
): StrokePoint[] {
  const makePt = (x: number, y: number): StrokePoint => ({ x, y, pressure: 0.5, t: timestamp });

  if (shape.kind === 'line' || shape.kind === 'arrow') {
    return [
      makePt(shape.x, shape.y),
      makePt(shape.x + shape.width * 0.5, shape.y + shape.height * 0.5),
      makePt(shape.x + shape.width, shape.y + shape.height),
    ];
  }

  if (shape.kind === 'rect') {
    const { x, y, width, height } = shape;
    return [
      makePt(x, y),
      makePt(x + width, y),
      makePt(x + width, y + height),
      makePt(x, y + height),
      makePt(x, y),
    ];
  }

  const rx = Math.abs(shape.width) / 2;
  const ry = Math.abs(shape.height) / 2;
  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  const steps = 16;
  const pts: StrokePoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    pts.push(makePt(cx + rx * Math.cos(theta), cy + ry * Math.sin(theta)));
  }
  return pts;
}

export function computeObjectBoundingBox(stroke: Stroke): BoundingBox {
  if (stroke.textAnnotation) {
    return getTextAnnotationBounds(stroke.textAnnotation);
  }
  if (stroke.shape) {
    const s = stroke.shape;
    const minX = Math.min(s.x, s.x + s.width);
    const maxX = Math.max(s.x, s.x + s.width);
    const minY = Math.min(s.y, s.y + s.height);
    const maxY = Math.max(s.y, s.y + s.height);
    const pad =
      s.kind === 'arrow'
        ? Math.max(12, stroke.style.size * 2.4)
        : Math.max(stroke.style.size * 0.75, 5);
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    };
  }
  return computeStrokeBoundingBox(stroke.points, stroke.style.size);
}

export function normalizeDragBox(
  start: Point,
  end: Point,
  lockSquare = false,
): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (!lockSquare) {
    return {
      x: Math.min(start.x, end.x),
      y: Math.min(start.y, end.y),
      width: Math.abs(dx),
      height: Math.abs(dy),
    };
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  const targetX = dx >= 0 ? start.x : start.x - side;
  const targetY = dy >= 0 ? start.y : start.y - side;
  return {
    x: targetX,
    y: targetY,
    width: side,
    height: side,
  };
}

export function snapLineEndpoint(start: Point, end: Point, snap15Deg = false): Point {
  if (!snap15Deg) {
    return end;
  }
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) {
    return end;
  }
  const stepRad = Math.PI / 12;
  const snappedAngle = Math.round(Math.atan2(dy, dx) / stepRad) * stepRad;
  return {
    x: Math.round((start.x + dist * Math.cos(snappedAngle)) * 10) / 10,
    y: Math.round((start.y + dist * Math.sin(snappedAngle)) * 10) / 10,
  };
}

export interface CreateShapeStrokeOptions {
  readonly id?: string;
  readonly pageId: string;
  readonly kind: ShapeKind;
  readonly start: Point;
  readonly end: Point;
  readonly color: string;
  readonly strokeWidth: number;
  readonly opacity?: number;
  readonly shiftKey?: boolean;
  readonly filled?: boolean;
  readonly createdAt?: number;
}

export function createShapeStroke(options: CreateShapeStrokeOptions): Stroke {
  const createdAt = options.createdAt ?? Date.now();
  const shape: CanvasShapeData = isBoxShape(options.kind)
    ? {
        kind: options.kind,
        ...normalizeDragBox(options.start, options.end, Boolean(options.shiftKey)),
        ...(options.filled ? { filled: true } : {}),
      }
    : (() => {
        const snappedEnd = snapLineEndpoint(options.start, options.end, Boolean(options.shiftKey));
        return {
          kind: options.kind,
          x: options.start.x,
          y: options.start.y,
          width: snappedEnd.x - options.start.x,
          height: snappedEnd.y - options.start.y,
        };
      })();

  const points = getShapePerimeterPoints(shape, createdAt);
  const stroke: Stroke = {
    id: options.id ?? crypto.randomUUID(),
    pageId: options.pageId,
    points,
    style: {
      tool: 'pen',
      color: options.color,
      size: options.strokeWidth,
      opacity: options.opacity ?? 1,
    },
    bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    createdAt,
    shape,
  };
  return {
    ...stroke,
    bbox: computeObjectBoundingBox(stroke),
  };
}

export interface CreateTextStrokeOptions {
  readonly id?: string;
  readonly pageId: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly color: string;
  readonly align?: 'left' | 'center';
  readonly createdAt?: number;
}

export function createTextStroke(options: CreateTextStrokeOptions): Stroke {
  const createdAt = options.createdAt ?? Date.now();
  const ann: TextAnnotationData = {
    text: options.text,
    x: options.x,
    y: options.y,
    fontSize: options.fontSize,
    color: options.color,
    align: options.align ?? 'left',
  };
  const stroke: Stroke = {
    id: options.id ?? crypto.randomUUID(),
    pageId: options.pageId,
    points: [{ x: ann.x, y: ann.y, pressure: 0.5, t: createdAt }],
    style: {
      tool: 'pen',
      color: options.color,
      size: Math.max(2, Math.round(options.fontSize / 6)),
      opacity: 1,
    },
    bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    createdAt,
    textAnnotation: ann,
  };
  return {
    ...stroke,
    bbox: computeObjectBoundingBox(stroke),
  };
}

export function updateTextStrokeContent(stroke: Stroke, nextText: string): Stroke {
  if (!stroke.textAnnotation) {
    return stroke;
  }
  const updated: Stroke = {
    ...stroke,
    textAnnotation: {
      ...stroke.textAnnotation,
      text: nextText,
    },
  };
  return {
    ...updated,
    bbox: computeObjectBoundingBox(updated),
  };
}

export function getSelectionBounds(strokes: readonly Stroke[]): BoundingBox | null {
  if (strokes.length === 0) {
    return null;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    const box = stroke.textAnnotation || stroke.shape ? computeObjectBoundingBox(stroke) : stroke.bbox;
    if (box.minX < minX) minX = box.minX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.maxY > maxY) maxY = box.maxY;
  }
  return { minX, minY, maxX, maxY };
}

function boxesIntersect(a: BoundingBox, b: BoundingBox): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function findObjectsInMarquee(
  strokes: readonly Stroke[],
  marquee: BoundingBox,
): Stroke[] {
  return strokes.filter((stroke) => {
    const box = stroke.textAnnotation || stroke.shape ? computeObjectBoundingBox(stroke) : stroke.bbox;
    return boxesIntersect(box, marquee);
  });
}

function hitTestShapeEdgeOrFill(
  shape: CanvasShapeData,
  strokeWidth: number,
  point: Point,
  tolerance: number,
): boolean {
  const threshold = tolerance + Math.max(2, strokeWidth * 0.55);
  const thrSq = threshold * threshold;

  if (shape.kind === 'line' || shape.kind === 'arrow') {
    const x2 = shape.x + shape.width;
    const y2 = shape.y + shape.height;
    return pointToSegmentDistanceSq(point.x, point.y, shape.x, shape.y, x2, y2) <= thrSq;
  }

  const minX = Math.min(shape.x, shape.x + shape.width);
  const maxX = Math.max(shape.x, shape.x + shape.width);
  const minY = Math.min(shape.y, shape.y + shape.height);
  const maxY = Math.max(shape.y, shape.y + shape.height);
  const w = maxX - minX;
  const h = maxY - minY;
  const insidePadded =
    point.x >= minX - threshold &&
    point.x <= maxX + threshold &&
    point.y >= minY - threshold &&
    point.y <= maxY + threshold;
  if (!insidePadded) {
    return false;
  }

  const smallEnoughForInteriorHit = w < 38 || h < 38;
  if (shape.filled || smallEnoughForInteriorHit) {
    return true;
  }

  if (shape.kind === 'rect') {
    const edges: ReadonlyArray<readonly [number, number, number, number]> = [
      [minX, minY, maxX, minY],
      [maxX, minY, maxX, maxY],
      [maxX, maxY, minX, maxY],
      [minX, maxY, minX, minY],
    ];
    return edges.some(
      ([x1, y1, x2, y2]) => pointToSegmentDistanceSq(point.x, point.y, x1, y1, x2, y2) <= thrSq,
    );
  }

  // Ellipse perimeter normalized test
  const rx = Math.max(4, w / 2);
  const ry = Math.max(4, h / 2);
  const cx = minX + w / 2;
  const cy = minY + h / 2;
  const nx = (point.x - cx) / rx;
  const ny = (point.y - cy) / ry;
  const normR = Math.hypot(nx, ny);
  const radialTolerance = Math.max(threshold / Math.min(rx, ry), 0.14);
  return Math.abs(normR - 1) <= radialTolerance;
}

export function hitTestSelectableObject(
  strokes: readonly Stroke[],
  point: Point,
  tolerance = 8,
): Stroke | null {
  for (let i = strokes.length - 1; i >= 0; i -= 1) {
    const stroke = strokes[i];
    if (!stroke) continue;

    if (stroke.textAnnotation) {
      const box = getTextAnnotationBounds(stroke.textAnnotation);
      if (
        point.x >= box.minX - tolerance &&
        point.x <= box.maxX + tolerance &&
        point.y >= box.minY - tolerance &&
        point.y <= box.maxY + tolerance
      ) {
        return stroke;
      }
      continue;
    }

    if (stroke.shape) {
      if (hitTestShapeEdgeOrFill(stroke.shape, stroke.style.size, point, tolerance)) {
        return stroke;
      }
      continue;
    }

    if (hitTestStroke(stroke, point, point, tolerance)) {
      return stroke;
    }
  }
  return null;
}

export function translateStrokeObject(stroke: Stroke, dx: number, dy: number): Stroke {
  const nextPoints = stroke.points.map((pt) => ({
    ...pt,
    x: pt.x + dx,
    y: pt.y + dy,
  }));
  const nextShape = stroke.shape
    ? {
        ...stroke.shape,
        x: stroke.shape.x + dx,
        y: stroke.shape.y + dy,
      }
    : undefined;
  const nextAnn = stroke.textAnnotation
    ? {
        ...stroke.textAnnotation,
        x: stroke.textAnnotation.x + dx,
        y: stroke.textAnnotation.y + dy,
      }
    : undefined;

  const updated: Stroke = {
    ...stroke,
    points: nextPoints,
    ...(nextShape ? { shape: nextShape } : {}),
    ...(nextAnn ? { textAnnotation: nextAnn } : {}),
  };
  return {
    ...updated,
    bbox: computeObjectBoundingBox(updated),
  };
}

export function resizeStrokeObject(
  stroke: Stroke,
  fromBox: BoundingBox,
  toBox: BoundingBox,
): Stroke {
  const fromW = Math.max(1, fromBox.maxX - fromBox.minX);
  const fromH = Math.max(1, fromBox.maxY - fromBox.minY);
  const toW = Math.max(8, toBox.maxX - toBox.minX);
  const toH = Math.max(8, toBox.maxY - toBox.minY);
  const scaleX = toW / fromW;
  const scaleY = toH / fromH;

  const mapPoint = (x: number, y: number): Point => ({
    x: toBox.minX + (x - fromBox.minX) * scaleX,
    y: toBox.minY + (y - fromBox.minY) * scaleY,
  });

  if (stroke.shape) {
    const s = stroke.shape;
    if (s.kind === 'line' || s.kind === 'arrow') {
      const p1 = mapPoint(s.x, s.y);
      const p2 = mapPoint(s.x + s.width, s.y + s.height);
      const nextShape: CanvasShapeData = {
        ...s,
        x: p1.x,
        y: p1.y,
        width: p2.x - p1.x,
        height: p2.y - p1.y,
      };
      const updated: Stroke = {
        ...stroke,
        shape: nextShape,
        points: getShapePerimeterPoints(nextShape, stroke.createdAt),
      };
      return {
        ...updated,
        bbox: computeObjectBoundingBox(updated),
      };
    }

    const p1 = mapPoint(s.x, s.y);
    const p2 = mapPoint(s.x + s.width, s.y + s.height);
    const nextShape: CanvasShapeData = {
      ...s,
      x: Math.min(p1.x, p2.x),
      y: Math.min(p1.y, p2.y),
      width: Math.max(8, Math.abs(p2.x - p1.x)),
      height: Math.max(8, Math.abs(p2.y - p1.y)),
    };
    const updated: Stroke = {
      ...stroke,
      shape: nextShape,
      points: getShapePerimeterPoints(nextShape, stroke.createdAt),
    };
    return {
      ...updated,
      bbox: computeObjectBoundingBox(updated),
    };
  }

  if (stroke.textAnnotation) {
    const ann = stroke.textAnnotation;
    const anchor = mapPoint(ann.x, ann.y);
    const scaleAvg = (scaleX + scaleY) * 0.5;
    const nextFontSize = Math.max(10, Math.min(96, Math.round(ann.fontSize * scaleAvg)));
    const nextAnn: TextAnnotationData = {
      ...ann,
      x: anchor.x,
      y: anchor.y,
      fontSize: nextFontSize,
    };
    const updated: Stroke = {
      ...stroke,
      points: [{ x: anchor.x, y: anchor.y, pressure: 0.5, t: stroke.createdAt }],
      textAnnotation: nextAnn,
    };
    return {
      ...updated,
      bbox: computeObjectBoundingBox(updated),
    };
  }

  const nextPoints = stroke.points.map((pt) => {
    const mapped = mapPoint(pt.x, pt.y);
    return { ...pt, x: mapped.x, y: mapped.y };
  });
  const updated: Stroke = {
    ...stroke,
    points: nextPoints,
  };
  return {
    ...updated,
    bbox: computeObjectBoundingBox(updated),
  };
}

export function updateLineEndpointStroke(
  stroke: Stroke,
  endpoint: 'start' | 'end',
  target: Point,
  snap15Deg = false,
): Stroke {
  if (!stroke.shape || (stroke.shape.kind !== 'line' && stroke.shape.kind !== 'arrow')) {
    return stroke;
  }
  const s = stroke.shape;
  const startPt: Point = { x: s.x, y: s.y };
  const endPt: Point = { x: s.x + s.width, y: s.y + s.height };

  const fixed = endpoint === 'start' ? endPt : startPt;
  const snappedTarget = snapLineEndpoint(fixed, target, snap15Deg);
  const nextStart = endpoint === 'start' ? snappedTarget : startPt;
  const nextEnd = endpoint === 'end' ? snappedTarget : endPt;

  const nextShape: CanvasShapeData = {
    ...s,
    x: nextStart.x,
    y: nextStart.y,
    width: nextEnd.x - nextStart.x,
    height: nextEnd.y - nextStart.y,
  };
  const updated: Stroke = {
    ...stroke,
    shape: nextShape,
    points: getShapePerimeterPoints(nextShape, stroke.createdAt),
  };
  return {
    ...updated,
    bbox: computeObjectBoundingBox(updated),
  };
}

/**
 * Draw-and-hold shape recognizer (line / rectangle / ellipse) invoked when the user
 * pauses briefly with the freehand pen before releasing.
 */
export function tryRecognizeHoldShape(
  points: readonly StrokePoint[],
  style: StrokeStyle,
  pageId: string,
): Stroke | null {
  if (points.length < 8) {
    return null;
  }

  let pathLen = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i]!;
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
    if (i > 0) {
      const prev = points[i - 1]!;
      pathLen += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    }
  }

  const start = points[0]!;
  const end = points[points.length - 1]!;
  const directDist = Math.hypot(end.x - start.x, end.y - start.y);

  // 1. Straight line snap
  if (directDist >= 36 && directDist / Math.max(1, pathLen) >= 0.94) {
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const orthoStep = Math.PI / 2;
    const nearestOrtho = Math.round(angle / orthoStep) * orthoStep;
    const alignedEnd =
      Math.abs(angle - nearestOrtho) <= (6 * Math.PI) / 180
        ? {
            x: start.x + directDist * Math.cos(nearestOrtho),
            y: start.y + directDist * Math.sin(nearestOrtho),
          }
        : end;

    return createShapeStroke({
      pageId,
      kind: 'line',
      start,
      end: alignedEnd,
      color: style.color,
      strokeWidth: style.size,
      opacity: style.opacity,
    });
  }

  // 2. Closed loop -> compare Ellipse vs Rectangle fit
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (w < 28 || h < 28 || directDist > Math.max(34, diag * 0.28)) {
    return null;
  }

  const cx = minX + w / 2;
  const cy = minY + h / 2;
  const rx = w / 2;
  const ry = h / 2;

  let ellipseErrSum = 0;
  let rectErrSum = 0;
  let quadrantMask = 0;

  for (const pt of points) {
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const qBit = (dx >= 0 ? 1 : 0) | (dy >= 0 ? 2 : 0);
    quadrantMask |= 1 << qBit;

    const r = Math.hypot(dx / rx, dy / ry);
    ellipseErrSum += Math.abs(r - 1);

    const ex = Math.min(Math.abs(pt.x - minX), Math.abs(pt.x - maxX)) / rx;
    const ey = Math.min(Math.abs(pt.y - minY), Math.abs(pt.y - maxY)) / ry;
    rectErrSum += Math.min(ex, ey);
  }

  if (quadrantMask !== 0b1111) {
    return null;
  }

  const ellipseErr = ellipseErrSum / points.length;
  const rectErr = rectErrSum / points.length;

  if (ellipseErr < 0.145 && ellipseErr <= rectErr * 0.88) {
    return createShapeStroke({
      pageId,
      kind: 'ellipse',
      start: { x: minX, y: minY },
      end: { x: maxX, y: maxY },
      color: style.color,
      strokeWidth: style.size,
      opacity: style.opacity,
    });
  }

  if (rectErr < 0.125 && rectErr <= ellipseErr * 0.88) {
    return createShapeStroke({
      pageId,
      kind: 'rect',
      start: { x: minX, y: minY },
      end: { x: maxX, y: maxY },
      color: style.color,
      strokeWidth: style.size,
      opacity: style.opacity,
    });
  }

  return null;
}
