import { computeObjectBoundingBox, getTextAnnotationBounds } from '../canvas/objects.ts';
import type { Point, Stroke, StrokeTool } from '../canvas/types.ts';
import { GRID_COLS, GRID_COLUMN_LABELS, GRID_ROWS } from './gridSnapshot.ts';

export type RecognizedStrokeShape =
  | 'dot'
  | 'horizontal-line'
  | 'vertical-line'
  | 'diagonal-line'
  | 'curve-arc'
  | 'closed-loop'
  | 'closed-polygon'
  | 'polyline';

export interface StrokeGeometryDescriptor {
  readonly index: number;
  readonly id: string;
  readonly tool: StrokeTool;
  readonly color: string;
  readonly shape: RecognizedStrokeShape;
  readonly start: Point;
  readonly end: Point;
  readonly bbox: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
    readonly width: number;
    readonly height: number;
  };
  readonly gridStartCell: string;
  readonly gridEndCell: string;
  readonly lengthPx: number;
  readonly angleDeg: number;
  readonly vertices: readonly Point[];
}

export interface SpatialVertexJunction {
  readonly point: Point;
  readonly gridCell: string;
  readonly strokeIndices: readonly number[];
}

export interface CanvasGeometrySummary {
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
  readonly strokeCount: number;
  readonly occupiedCells: readonly string[];
  readonly overallBounds: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  } | null;
  readonly descriptors: readonly StrokeGeometryDescriptor[];
  readonly junctions: readonly SpatialVertexJunction[];
  readonly userPrompt: string;
  readonly promptText: string;
}

export function mapPointToGridCell(
  x: number,
  y: number,
  width: number,
  height: number,
): string {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const col = Math.max(
    0,
    Math.min(GRID_COLS - 1, Math.floor((x / safeW) * GRID_COLS)),
  );
  const row = Math.max(
    0,
    Math.min(GRID_ROWS - 1, Math.floor((y / safeH) * GRID_ROWS)),
  );
  const colLabel = GRID_COLUMN_LABELS[col] ?? 'A';
  return `${colLabel}${row + 1}`;
}

function pointToLineDistance(pt: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(pt.x - start.x, pt.y - start.y);
  }
  const num = Math.abs(dy * pt.x - dx * pt.y + end.x * start.y - end.y * start.x);
  return num / Math.sqrt(lenSq);
}

/**
 * Ramer-Douglas-Peucker polyline simplification to extract key geometric corners/waypoints.
 */
export function simplifyPolylineRDP(
  points: readonly Point[],
  epsilon = 6,
  maxVertices = 12,
): Point[] {
  if (points.length <= 2) {
    return points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  }

  const rdp = (slice: readonly Point[]): Point[] => {
    if (slice.length <= 2) {
      return [...slice];
    }
    const first = slice[0]!;
    const last = slice[slice.length - 1]!;
    let maxDist = 0;
    let maxIndex = 0;

    for (let i = 1; i < slice.length - 1; i += 1) {
      const dist = pointToLineDistance(slice[i]!, first, last);
      if (dist > maxDist) {
        maxDist = dist;
        maxIndex = i;
      }
    }

    if (maxDist > epsilon) {
      const left = rdp(slice.slice(0, maxIndex + 1));
      const right = rdp(slice.slice(maxIndex));
      return [...left.slice(0, -1), ...right];
    }

    return [first, last];
  };

  let simplified = rdp(points);
  if (simplified.length > maxVertices) {
    const step = (simplified.length - 1) / (maxVertices - 1);
    const sampled: Point[] = [];
    for (let i = 0; i < maxVertices; i += 1) {
      const idx = Math.min(simplified.length - 1, Math.round(i * step));
      const pt = simplified[idx];
      if (pt) sampled.push(pt);
    }
    simplified = sampled;
  }

  return simplified.map((p) => ({
    x: Math.round(p.x),
    y: Math.round(p.y),
  }));
}

function computePathLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) {
      total += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }
  return total;
}

export function classifyStrokeShape(
  points: readonly Point[],
  simplifiedVertices: readonly Point[],
  pathLength: number,
  bboxWidth: number,
  bboxHeight: number,
): RecognizedStrokeShape {
  if (points.length <= 1 || (bboxWidth < 10 && bboxHeight < 10 && pathLength < 20)) {
    return 'dot';
  }

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const directDist = Math.hypot(last.x - first.x, last.y - first.y);
  const linearity = pathLength > 0 ? directDist / pathLength : 0;

  // Closed shape check (circle/ellipse vs polygon)
  if (pathLength >= 40 && directDist <= Math.max(18, pathLength * 0.16)) {
    return simplifiedVertices.length <= 6 ? 'closed-polygon' : 'closed-loop';
  }

  if (linearity >= 0.9) {
    const dx = Math.abs(last.x - first.x);
    const dy = Math.abs(last.y - first.y);
    if (dy <= dx * 0.22) {
      return 'horizontal-line';
    }
    if (dx <= dy * 0.22) {
      return 'vertical-line';
    }
    return 'diagonal-line';
  }

  if (simplifiedVertices.length <= 4) {
    return 'curve-arc';
  }
  return 'polyline';
}

function describeStroke(
  stroke: Stroke,
  index: number,
  width: number,
  height: number,
): StrokeGeometryDescriptor | null {
  if (stroke.points.length === 0 && !stroke.textAnnotation && !stroke.shape) {
    return null;
  }

  if (stroke.textAnnotation) {
    const ann = stroke.textAnnotation;
    const rawBox = getTextAnnotationBounds(ann);
    const minX = Math.round(rawBox.minX);
    const minY = Math.round(rawBox.minY);
    const maxX = Math.round(rawBox.maxX);
    const maxY = Math.round(rawBox.maxY);
    const pt = { x: Math.round(ann.x), y: Math.round(ann.y) };
    const cell = mapPointToGridCell(pt.x, pt.y, width, height);
    return {
      index,
      id: stroke.id,
      tool: stroke.style.tool,
      color: stroke.style.color,
      shape: 'dot',
      start: pt,
      end: pt,
      bbox: {
        minX,
        minY,
        maxX,
        maxY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
      },
      gridStartCell: cell,
      gridEndCell: cell,
      lengthPx: 0,
      angleDeg: 0,
      vertices: [pt],
    };
  }

  if (stroke.shape && stroke.points.length === 0) {
    const sh = stroke.shape;
    const rawBox = computeObjectBoundingBox(stroke);
    const minX = Math.round(rawBox.minX);
    const minY = Math.round(rawBox.minY);
    const maxX = Math.round(rawBox.maxX);
    const maxY = Math.round(rawBox.maxY);
    const start = { x: Math.round(sh.x), y: Math.round(sh.y) };
    const end = { x: Math.round(sh.x + sh.width), y: Math.round(sh.y + sh.height) };
    const isLine = sh.kind === 'line' || sh.kind === 'arrow';
    const shapeKind: RecognizedStrokeShape = isLine
      ? Math.abs(sh.height) <= Math.abs(sh.width) * 0.22
        ? 'horizontal-line'
        : Math.abs(sh.width) <= Math.abs(sh.height) * 0.22
          ? 'vertical-line'
          : 'diagonal-line'
      : sh.kind === 'ellipse'
        ? 'closed-loop'
        : 'closed-polygon';
    const vertices: Point[] = isLine
      ? [start, end]
      : [
          { x: minX, y: minY },
          { x: maxX, y: minY },
          { x: maxX, y: maxY },
          { x: minX, y: maxY },
        ];
    return {
      index,
      id: stroke.id,
      tool: stroke.style.tool,
      color: stroke.style.color,
      shape: shapeKind,
      start,
      end,
      bbox: {
        minX,
        minY,
        maxX,
        maxY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
      },
      gridStartCell: mapPointToGridCell(start.x, start.y, width, height),
      gridEndCell: mapPointToGridCell(end.x, end.y, width, height),
      lengthPx: Math.round(Math.hypot(sh.width, sh.height)),
      angleDeg: Math.round((Math.atan2(sh.height, sh.width) * 180) / Math.PI),
      vertices,
    };
  }

  const rawPts: Point[] = stroke.points.map((p) => ({ x: p.x, y: p.y }));
  const first = rawPts[0]!;
  const last = rawPts[rawPts.length - 1]!;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of rawPts) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const bboxWidth = Math.round(maxX - minX);
  const bboxHeight = Math.round(maxY - minY);
  const lengthPx = Math.round(computePathLength(rawPts));
  const vertices = simplifyPolylineRDP(rawPts, 6, 10);
  const shape = classifyStrokeShape(rawPts, vertices, lengthPx, bboxWidth, bboxHeight);
  const angleDeg = Math.round(
    (Math.atan2(last.y - first.y, last.x - first.x) * 180) / Math.PI,
  );

  return {
    index,
    id: stroke.id,
    tool: stroke.style.tool,
    color: stroke.style.color,
    shape,
    start: { x: Math.round(first.x), y: Math.round(first.y) },
    end: { x: Math.round(last.x), y: Math.round(last.y) },
    bbox: {
      minX: Math.round(minX),
      minY: Math.round(minY),
      maxX: Math.round(maxX),
      maxY: Math.round(maxY),
      width: bboxWidth,
      height: bboxHeight,
    },
    gridStartCell: mapPointToGridCell(first.x, first.y, width, height),
    gridEndCell: mapPointToGridCell(last.x, last.y, width, height),
    lengthPx,
    angleDeg,
    vertices,
  };
}

function detectEndpointJunctions(
  descriptors: readonly StrokeGeometryDescriptor[],
  width: number,
  height: number,
  tolerancePx = 20,
): SpatialVertexJunction[] {
  const endpoints: Array<{ strokeIndex: number; pt: Point }> = [];
  for (const desc of descriptors) {
    endpoints.push({ strokeIndex: desc.index, pt: desc.start });
    if (desc.shape !== 'dot') {
      endpoints.push({ strokeIndex: desc.index, pt: desc.end });
    }
  }

  const visited = new Set<number>();
  const junctions: SpatialVertexJunction[] = [];

  for (let i = 0; i < endpoints.length; i += 1) {
    if (visited.has(i)) continue;
    const seed = endpoints[i]!;
    const clusterIndices = new Set<number>([seed.strokeIndex]);
    let sumX = seed.pt.x;
    let sumY = seed.pt.y;
    let count = 1;

    for (let j = i + 1; j < endpoints.length; j += 1) {
      if (visited.has(j)) continue;
      const cand = endpoints[j]!;
      if (Math.hypot(cand.pt.x - seed.pt.x, cand.pt.y - seed.pt.y) <= tolerancePx) {
        visited.add(j);
        clusterIndices.add(cand.strokeIndex);
        sumX += cand.pt.x;
        sumY += cand.pt.y;
        count += 1;
      }
    }

    if (clusterIndices.size >= 2) {
      visited.add(i);
      const avgPt = { x: Math.round(sumX / count), y: Math.round(sumY / count) };
      junctions.push({
        point: avgPt,
        gridCell: mapPointToGridCell(avgPt.x, avgPt.y, width, height),
        strokeIndices: [...clusterIndices].sort((a, b) => a - b),
      });
    }
  }

  return junctions.slice(0, 12);
}

export interface BuildStrokeSummaryOptions {
  readonly strokes: readonly Stroke[];
  readonly width: number;
  readonly height: number;
  readonly userPrompt?: string;
}

/**
 * Extracts a structured local geometric & grid-coordinate summary of the user's canvas
 * strokes for text-only reasoning models such as DeepSeek (`deepseek-chat`).
 */
export function buildStrokeGeometrySummary(
  options: BuildStrokeSummaryOptions,
): CanvasGeometrySummary {
  const safeWidth = Math.max(1, Math.round(options.width));
  const safeHeight = Math.max(1, Math.round(options.height));
  const userPrompt = options.userPrompt?.trim() ?? '';

  const descriptors: StrokeGeometryDescriptor[] = [];
  const occupiedCellSet = new Set<string>();

  let overallMinX = Infinity;
  let overallMinY = Infinity;
  let overallMaxX = -Infinity;
  let overallMaxY = -Infinity;

  options.strokes.forEach((stroke, idx) => {
    const desc = describeStroke(stroke, idx + 1, safeWidth, safeHeight);
    if (!desc) return;
    descriptors.push(desc);

    for (const pt of desc.vertices) {
      occupiedCellSet.add(mapPointToGridCell(pt.x, pt.y, safeWidth, safeHeight));
    }

    if (desc.bbox.minX < overallMinX) overallMinX = desc.bbox.minX;
    if (desc.bbox.minY < overallMinY) overallMinY = desc.bbox.minY;
    if (desc.bbox.maxX > overallMaxX) overallMaxX = desc.bbox.maxX;
    if (desc.bbox.maxY > overallMaxY) overallMaxY = desc.bbox.maxY;
  });

  const overallBounds =
    descriptors.length > 0
      ? {
          minX: overallMinX,
          minY: overallMinY,
          maxX: overallMaxX,
          maxY: overallMaxY,
        }
      : null;

  const occupiedCells = [...occupiedCellSet];
  const junctions = detectEndpointJunctions(descriptors, safeWidth, safeHeight);

  const maxDescribed = 32;
  const shownDescriptors =
    descriptors.length > maxDescribed ? descriptors.slice(-maxDescribed) : descriptors;

  const lines: string[] = [
    `Canvas Space: ${safeWidth}x${safeHeight}px | Reference Grid: 10x10 (cols A-J = ${(safeWidth / GRID_COLS).toFixed(1)}px/col, rows 1-10 = ${(safeHeight / GRID_ROWS).toFixed(1)}px/row)`,
    `Total Strokes: ${descriptors.length}`,
  ];

  if (overallBounds) {
    lines.push(
      `Overall Ink Bounding Box: [${overallBounds.minX}, ${overallBounds.minY}] -> [${overallBounds.maxX}, ${overallBounds.maxY}] | Occupied Grid Cells: ${occupiedCells.join(', ')}`,
    );
  }

  if (userPrompt) {
    lines.push(`User Guidance Prompt: "${userPrompt}"`);
  }

  lines.push('Stroke Geometric Features:');
  for (const d of shownDescriptors) {
    const rawStroke = options.strokes[d.index - 1];
    if (rawStroke?.textAnnotation) {
      lines.push(
        `- #${d.index} [text-annotation "${rawStroke.textAnnotation.text}" at (${Math.round(rawStroke.textAnnotation.x)},${Math.round(rawStroke.textAnnotation.y)}), cell ${d.gridStartCell}]`,
      );
      continue;
    }
    if (rawStroke?.shape) {
      const sh = rawStroke.shape;
      lines.push(
        `- #${d.index} [shape ${sh.kind}, x=${Math.round(sh.x)}, y=${Math.round(sh.y)}, w=${Math.round(sh.width)}, h=${Math.round(sh.height)}, cells ${d.gridStartCell}..${d.gridEndCell}]`,
      );
      continue;
    }
    const vertexStr = d.vertices.map((v) => `(${v.x},${v.y})`).join(' -> ');
    lines.push(
      `- #${d.index} [${d.tool}, ${d.shape}, len=${d.lengthPx}px, angle=${d.angleDeg}deg, cells ${d.gridStartCell}..${d.gridEndCell}, bbox=[${d.bbox.minX},${d.bbox.minY},${d.bbox.maxX},${d.bbox.maxY}]]: ${vertexStr}`,
    );
  }

  if (descriptors.length > maxDescribed) {
    lines.push(
      `... (${descriptors.length - maxDescribed} earlier strokes omitted; showing latest ${shownDescriptors.length})`,
    );
  }

  if (junctions.length > 0) {
    lines.push('Detected Connected Vertex Junctions:');
    for (const j of junctions) {
      lines.push(
        `- Strokes #${j.strokeIndices.join(', #')} meet near (${j.point.x}, ${j.point.y}) [cell ${j.gridCell}]`,
      );
    }
  }

  return {
    width: safeWidth,
    height: safeHeight,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    strokeCount: descriptors.length,
    occupiedCells,
    overallBounds,
    descriptors,
    junctions,
    userPrompt,
    promptText: lines.join('\n'),
  };
}

/**
 * Computes concise Page Space landmark anchors (ink bounding box, centroid, key vertices/text)
 * appended to VLM vision prompts so generated SVG trace coordinates align more accurately.
 */
export function computeCanvasAnchorContext(
  strokes: readonly Stroke[],
  width: number,
  height: number,
  referenceImages?: readonly { readonly x: number; readonly y: number; readonly width: number; readonly height: number }[],
): string {
  const parts: string[] = [];

  if (referenceImages && referenceImages.length > 0) {
    referenceImages.slice(0, 3).forEach((img, idx) => {
      const ix1 = Math.round(img.x);
      const iy1 = Math.round(img.y);
      const ix2 = Math.round(img.x + img.width);
      const iy2 = Math.round(img.y + img.height);
      const tl = mapPointToGridCell(ix1, iy1, width, height);
      const br = mapPointToGridCell(Math.max(ix1, ix2 - 1), Math.max(iy1, iy2 - 1), width, height);
      parts.push(`Imported Image #${idx + 1} Bounds: x=${ix1}..${ix2}, y=${iy1}..${iy2} (${tl}-${br})`);
    });
  }

  if (strokes.length === 0) {
    return parts.join(' | ');
  }
  const summary = buildStrokeGeometrySummary({
    strokes,
    width,
    height,
  });
  if (!summary.overallBounds) {
    return parts.join(' | ');
  }
  const { minX, minY, maxX, maxY } = summary.overallBounds;
  const cx = Math.round((minX + maxX) / 2);
  const cy = Math.round((minY + maxY) / 2);
  parts.push(
    `Ink Bounding Box: x=${Math.round(minX)}..${Math.round(maxX)}, y=${Math.round(minY)}..${Math.round(maxY)}, Center=(${cx},${cy})`,
  );
  if (summary.occupiedCells.length > 0) {
    parts.push(`Occupied Cells: ${summary.occupiedCells.slice(0, 14).join(',')}`);
  }
  if (summary.junctions.length > 0) {
    const jStr = summary.junctions
      .slice(0, 4)
      .map((j) => `(${j.point.x},${j.point.y}@${j.gridCell})`)
      .join(' ');
    parts.push(`Key Junctions: ${jStr}`);
  }
  return parts.join(' | ');
}
