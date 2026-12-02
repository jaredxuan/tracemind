import { describe, expect, it } from 'vitest';
import { hitTestStroke } from '../../canvas/eraser.ts';
import { AddStrokesCommand, HistoryManager } from '../../canvas/history.ts';
import type { Point, Stroke } from '../../canvas/types.ts';
import type { SvgGeometryLike } from '../../evaluation/traceScorer.ts';
import {
  clampTraceLabelCoordinates,
  convertTraceToCanvasStrokes,
} from '../commitToCanvas.ts';

function mockLineGeometry(d: string): SvgGeometryLike | null {
  const matches = [...d.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)];
  if (matches.length < 2) return null;
  const pts: Point[] = matches.map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  const a = pts[0]!;
  const b = pts[1]!;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  return {
    getTotalLength: () => len,
    getPointAtLength: (dist) => {
      const t = len === 0 ? 0 : Math.max(0, Math.min(1, dist / len));
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    },
  };
}

describe('convertTraceToCanvasStrokes & AddStrokesCommand', () => {
  it('converts AI paths and text labels into Undoable & Erasable canvas strokes', () => {
    const converted = convertTraceToCanvasStrokes({
      pageId: 'page-1',
      tracePaths: [
        { id: 'p1', d: 'M 100 100 L 200 100', stepLabel: '引线', color: '#10b981' },
      ],
      traceLabels: [
        {
          id: 'l1',
          text: '果蒂',
          x: 240,
          y: 100,
          color: '#10b981',
          fontSize: 18,
          stepIndex: 0,
        },
      ],
      snapshotWidth: 1000,
      snapshotHeight: 800,
      viewportWidth: 1000,
      viewportHeight: 800,
      defaultColor: '#10b981',
      createGeometryElement: mockLineGeometry,
    });

    expect(converted).toHaveLength(2);
    expect(converted[0]?.textAnnotation).toBeUndefined();
    expect(converted[0]?.points.length).toBeGreaterThan(2);
    expect(converted[1]?.textAnnotation).toMatchObject({
      text: '果蒂',
      x: 240,
      y: 100,
      fontSize: 18,
    });

    // Eraser must be able to hit the committed text label directly
    const labelStroke = converted[1]!;
    expect(hitTestStroke(labelStroke, { x: 240, y: 90 }, { x: 240, y: 110 }, 10)).toBe(true);
    expect(hitTestStroke(labelStroke, { x: 500, y: 500 }, { x: 520, y: 500 }, 10)).toBe(false);

    // Command history commits and undoes both path + label atomically in one step
    const history = new HistoryManager();
    let strokes: Stroke[] = [];
    const exec = history.execute(new AddStrokesCommand('page-1', converted), strokes);
    strokes = exec.strokes;
    expect(strokes).toHaveLength(2);
    expect(exec.delta.upserts).toHaveLength(2);

    const undone = history.undo('page-1', strokes)!;
    expect(undone.strokes).toEqual([]);
    expect(undone.delta.deleteIds).toHaveLength(2);
  });

  it('clamps near-edge labels consistently and honors preserveCoordinateScale', () => {
    expect(clampTraceLabelCoordinates(4, 1200, 1000, 800)).toEqual({ x: 24, y: 780 });

    const converted = convertTraceToCanvasStrokes({
      pageId: 'page-1',
      tracePaths: [
        { id: 'p1', d: 'M 100 100 L 200 100', stepLabel: '引线' },
      ],
      traceLabels: [
        {
          id: 'l-edge',
          text: '边缘标签',
          x: 2,
          y: 5,
          color: '#10b981',
          fontSize: 18,
          stepIndex: 0,
        },
      ],
      snapshotWidth: 1000,
      snapshotHeight: 800,
      viewportWidth: 1400,
      viewportHeight: 900,
      preserveCoordinateScale: true,
      defaultColor: '#10b981',
      createGeometryElement: mockLineGeometry,
    });

    // Coordinates stay 1:1 (not stretched to 1400/1000) while label clamps inside viewport margin
    expect(converted[0]?.points[0]?.x).toBe(100);
    expect(converted[1]?.textAnnotation?.x).toBe(24);
    expect(converted[1]?.textAnnotation?.y).toBe(20);
  });

  it('commits traceAnchors even when traceLabels are also present and clamps anchor notes cleanly', () => {
    const converted = convertTraceToCanvasStrokes({
      pageId: 'page-anchors',
      tracePaths: [],
      traceLabels: [
        {
          id: 'l-angle',
          text: '90°',
          x: 240,
          y: 160,
          color: '#0284c7',
          fontSize: 18,
          stepIndex: 0,
        },
      ],
      traceAnchors: [
        {
          id: 'a1',
          number: 1,
          x: 980,
          y: 120,
          radius: 36,
          title: '检查直角垂足定位',
          detail: '确保垂足落在线段上',
          color: '#0284c7',
          stepIndex: 0,
        },
      ],
      snapshotWidth: 1000,
      snapshotHeight: 800,
      viewportWidth: 1000,
      viewportHeight: 800,
      preserveCoordinateScale: true,
      defaultColor: '#0284c7',
    });

    const texts = converted.map((s) => s.textAnnotation?.text);
    expect(texts).toContain('90°');
    expect(texts).toContain('① 检查直角垂足定位');
    const anchorNote = converted.find((s) =>
      s.textAnnotation?.text.includes('① 检查直角垂足定位'),
    );
    expect(anchorNote).toBeDefined();
    expect(anchorNote!.bbox.maxX).toBeLessThanOrEqual(1000);
  });
});
