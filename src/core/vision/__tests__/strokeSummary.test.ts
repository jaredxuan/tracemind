import { describe, expect, it } from 'vitest';
import { computeStrokeBoundingBox } from '../../canvas/eraser.ts';
import type { Point, Stroke, StrokePoint } from '../../canvas/types.ts';
import {
  buildStrokeGeometrySummary,
  mapPointToGridCell,
  simplifyPolylineRDP,
} from '../strokeSummary.ts';

function makeStroke(id: string, coords: readonly Point[], tool: 'pen' | 'highlighter' = 'pen'): Stroke {
  const points: StrokePoint[] = coords.map((pt, idx) => ({
    x: pt.x,
    y: pt.y,
    pressure: 0.5,
    t: idx * 16,
  }));
  return {
    id,
    pageId: 'page-1',
    points,
    style: { tool, color: '#18181b', size: 4, opacity: 1 },
    bbox: computeStrokeBoundingBox(points, 4),
    createdAt: Date.now(),
  };
}

describe('strokeSummary geometric extraction', () => {
  it('maps canvas pixel coordinates accurately to A1-J10 grid cells', () => {
    expect(mapPointToGridCell(0, 0, 1000, 800)).toBe('A1');
    expect(mapPointToGridCell(550, 440, 1000, 800)).toBe('F6');
    expect(mapPointToGridCell(999, 799, 1000, 800)).toBe('J10');
  });

  it('simplifies dense polylines while preserving dominant vertices', () => {
    const denseLShape: Point[] = [
      { x: 100, y: 100 },
      { x: 150, y: 101 },
      { x: 200, y: 100 },
      { x: 250, y: 99 },
      { x: 300, y: 100 },
      { x: 300, y: 180 },
      { x: 301, y: 260 },
      { x: 300, y: 340 },
    ];

    const simplified = simplifyPolylineRDP(denseLShape, 5, 10);
    expect(simplified).toEqual([
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 340 },
    ]);
  });

  it('classifies lines, detects vertex junctions, and embeds userPrompt in summary', () => {
    const baseLine = makeStroke('s1', [
      { x: 200, y: 500 },
      { x: 400, y: 500 },
      { x: 600, y: 500 },
    ]);
    const diagLine = makeStroke('s2', [
      { x: 202, y: 498 },
      { x: 400, y: 220 },
    ]);

    const summary = buildStrokeGeometrySummary({
      strokes: [baseLine, diagLine],
      width: 1000,
      height: 800,
      userPrompt: '求斜边高线',
    });

    expect(summary.strokeCount).toBe(2);
    expect(summary.descriptors[0]?.shape).toBe('horizontal-line');
    expect(summary.descriptors[1]?.shape).toBe('diagonal-line');
    expect(summary.junctions).toHaveLength(1);
    expect(summary.junctions[0]?.strokeIndices).toEqual([1, 2]);
    expect(summary.promptText).toContain('Canvas Space: 1000x800px');
    expect(summary.promptText).toContain('求斜边高线');
    expect(summary.promptText).toContain('Detected Connected Vertex Junctions');
  });

  it('describes empty-points textAnnotation/shape objects and retains the latest 32 strokes when truncated', () => {
    const emptyPointText: Stroke = {
      id: 'txt-latest',
      pageId: 'page-1',
      points: [],
      style: { tool: 'pen', color: '#18181b', size: 3, opacity: 1 },
      bbox: { minX: 480, minY: 280, maxX: 600, maxY: 320 },
      createdAt: 999,
      textAnnotation: {
        text: '关键直角点 H',
        x: 520,
        y: 300,
        fontSize: 18,
        color: '#0284c7',
      },
    };
    const emptyPointShape: Stroke = {
      id: 'shape-latest',
      pageId: 'page-1',
      points: [],
      style: { tool: 'pen', color: '#18181b', size: 3, opacity: 1 },
      bbox: { minX: 600, minY: 200, maxX: 740, maxY: 320 },
      createdAt: 1000,
      shape: { kind: 'rect', x: 600, y: 200, width: 140, height: 120 },
    };

    const manyStrokes: Stroke[] = Array.from({ length: 34 }, (_, idx) =>
      makeStroke(`s-${idx + 1}`, [
        { x: 40 + idx * 10, y: 100 },
        { x: 80 + idx * 10, y: 100 },
      ]),
    );
    manyStrokes.push(emptyPointText, emptyPointShape);

    const summary = buildStrokeGeometrySummary({
      strokes: manyStrokes,
      width: 1000,
      height: 800,
    });

    expect(summary.strokeCount).toBe(36);
    expect(summary.promptText).toContain('4 earlier strokes omitted; showing latest 32');
    expect(summary.promptText).not.toContain('- #1 [');
    expect(summary.promptText).not.toContain('- #4 [');
    expect(summary.promptText).toContain('text-annotation "关键直角点 H"');
    expect(summary.promptText).toContain('[shape rect, x=600, y=200');
  });
});
