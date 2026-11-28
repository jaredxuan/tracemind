import { describe, expect, it } from 'vitest';
import { hitTestStroke } from '../../canvas/eraser.ts';
import { AddStrokesCommand, HistoryManager } from '../../canvas/history.ts';
import type { Point, Stroke } from '../../canvas/types.ts';
import type { SvgGeometryLike } from '../../evaluation/traceScorer.ts';
import { convertTraceToCanvasStrokes } from '../commitToCanvas.ts';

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
});
