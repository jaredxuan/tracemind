import type { BoundingBox, Point, Stroke, StrokePoint } from './types.ts';

export function computeStrokeBoundingBox(
  points: readonly StrokePoint[],
  strokeWidth: number,
): BoundingBox {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  const padding = Math.max(strokeWidth * 0.75, 4);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }

  return {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
  };
}

function boxesOverlap(a: BoundingBox, b: BoundingBox): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function pointToSegmentDistanceSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;

  if (abLenSq === 0) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }

  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq));
  const projX = ax + t * abx;
  const projY = ay + t * aby;
  const dx = px - projX;
  const dy = py - projY;
  return dx * dx + dy * dy;
}

function orient2d(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment(ax: number, ay: number, bx: number, by: number, px: number, py: number): boolean {
  return (
    px >= Math.min(ax, bx) - 1e-9 &&
    px <= Math.max(ax, bx) + 1e-9 &&
    py >= Math.min(ay, by) - 1e-9 &&
    py <= Math.max(ay, by) + 1e-9
  );
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const d1 = orient2d(cx, cy, dx, dy, ax, ay);
  const d2 = orient2d(cx, cy, dx, dy, bx, by);
  const d3 = orient2d(ax, ay, bx, by, cx, cy);
  const d4 = orient2d(ax, ay, bx, by, dx, dy);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (Math.abs(d1) < 1e-9 && onSegment(cx, cy, dx, dy, ax, ay)) return true;
  if (Math.abs(d2) < 1e-9 && onSegment(cx, cy, dx, dy, bx, by)) return true;
  if (Math.abs(d3) < 1e-9 && onSegment(ax, ay, bx, by, cx, cy)) return true;
  if (Math.abs(d4) < 1e-9 && onSegment(ax, ay, bx, by, dx, dy)) return true;
  return false;
}

export function segmentToSegmentDistanceSq(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) {
    return 0;
  }

  return Math.min(
    pointToSegmentDistanceSq(ax, ay, cx, cy, dx, dy),
    pointToSegmentDistanceSq(bx, by, cx, cy, dx, dy),
    pointToSegmentDistanceSq(cx, cy, ax, ay, bx, by),
    pointToSegmentDistanceSq(dx, dy, ax, ay, bx, by),
  );
}

/**
 * Tests whether a swept eraser segment `(eraserStart -> eraserEnd)` of radius `eraserRadius`
 * intersects the given stroke polyline, preventing tunneling on fast pointer movements.
 */
export function hitTestStroke(
  stroke: Stroke,
  eraserStart: Point,
  eraserEnd: Point,
  eraserRadius: number,
): boolean {
  if (stroke.points.length === 0 && !stroke.shape && !stroke.textAnnotation) {
    return false;
  }

  const effectiveRadius = eraserRadius + stroke.style.size * 0.45;
  const eraserBox: BoundingBox = {
    minX: Math.min(eraserStart.x, eraserEnd.x) - effectiveRadius,
    minY: Math.min(eraserStart.y, eraserEnd.y) - effectiveRadius,
    maxX: Math.max(eraserStart.x, eraserEnd.x) + effectiveRadius,
    maxY: Math.max(eraserStart.y, eraserEnd.y) + effectiveRadius,
  };

  if (!boxesOverlap(stroke.bbox, eraserBox)) {
    return false;
  }

  if (stroke.textAnnotation) {
    return true;
  }

  const hitRadiusSq = effectiveRadius * effectiveRadius;

  if (stroke.shape) {
    const s = stroke.shape;
    if (s.kind === 'line' || s.kind === 'arrow') {
      return (
        segmentToSegmentDistanceSq(
          s.x,
          s.y,
          s.x + s.width,
          s.y + s.height,
          eraserStart.x,
          eraserStart.y,
          eraserEnd.x,
          eraserEnd.y,
        ) <= hitRadiusSq
      );
    }

    const minX = Math.min(s.x, s.x + s.width);
    const maxX = Math.max(s.x, s.x + s.width);
    const minY = Math.min(s.y, s.y + s.height);
    const maxY = Math.max(s.y, s.y + s.height);

    if (s.filled) {
      return true;
    }

    if (s.kind === 'rect') {
      const edges: ReadonlyArray<readonly [number, number, number, number]> = [
        [minX, minY, maxX, minY],
        [maxX, minY, maxX, maxY],
        [maxX, maxY, minX, maxY],
        [minX, maxY, minX, minY],
      ];
      return edges.some(
        ([x1, y1, x2, y2]) =>
          segmentToSegmentDistanceSq(x1, y1, x2, y2, eraserStart.x, eraserStart.y, eraserEnd.x, eraserEnd.y) <=
          hitRadiusSq,
      );
    }

    // Ellipse perimeter test
    const cx = minX + (maxX - minX) / 2;
    const cy = minY + (maxY - minY) / 2;
    const rx = Math.max(2, (maxX - minX) / 2);
    const ry = Math.max(2, (maxY - minY) / 2);
    const steps = 20;
    for (let i = 0; i < steps; i += 1) {
      const t1 = (i / steps) * Math.PI * 2;
      const t2 = ((i + 1) / steps) * Math.PI * 2;
      if (
        segmentToSegmentDistanceSq(
          cx + rx * Math.cos(t1),
          cy + ry * Math.sin(t1),
          cx + rx * Math.cos(t2),
          cy + ry * Math.sin(t2),
          eraserStart.x,
          eraserStart.y,
          eraserEnd.x,
          eraserEnd.y,
        ) <= hitRadiusSq
      ) {
        return true;
      }
    }
    return false;
  }

  const first = stroke.points[0];
  if (!first) {
    return false;
  }

  if (stroke.points.length === 1) {
    return (
      pointToSegmentDistanceSq(
        first.x,
        first.y,
        eraserStart.x,
        eraserStart.y,
        eraserEnd.x,
        eraserEnd.y,
      ) <= hitRadiusSq
    );
  }

  for (let i = 0; i < stroke.points.length - 1; i += 1) {
    const p1 = stroke.points[i];
    const p2 = stroke.points[i + 1];
    if (!p1 || !p2) {
      continue;
    }

    if (
      segmentToSegmentDistanceSq(
        p1.x,
        p1.y,
        p2.x,
        p2.y,
        eraserStart.x,
        eraserStart.y,
        eraserEnd.x,
        eraserEnd.y,
      ) <= hitRadiusSq
    ) {
      return true;
    }
  }

  return false;
}

export function findHitStrokeIds(
  strokes: readonly Stroke[],
  eraserStart: Point,
  eraserEnd: Point,
  eraserRadius: number,
  excludedIds?: ReadonlySet<string>,
): string[] {
  const hits: string[] = [];

  for (const stroke of strokes) {
    if (excludedIds?.has(stroke.id)) {
      continue;
    }
    if (hitTestStroke(stroke, eraserStart, eraserEnd, eraserRadius)) {
      hits.push(stroke.id);
    }
  }

  return hits;
}
