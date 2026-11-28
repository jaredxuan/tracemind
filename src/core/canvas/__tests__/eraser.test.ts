import { describe, expect, it } from 'vitest';
import { computeStrokeBoundingBox, findHitStrokeIds, hitTestStroke } from '../eraser.ts';
import type { Stroke, StrokePoint } from '../types.ts';

function makeStroke(id: string, points: StrokePoint[], size = 4): Stroke {
  return {
    id,
    pageId: 'page-1',
    points,
    style: {
      tool: 'pen',
      color: '#18181b',
      size,
      opacity: 1,
    },
    bbox: computeStrokeBoundingBox(points, size),
    createdAt: 1,
  };
}

describe('eraser hit testing', () => {
  it('detects swept eraser intersection across a stroke even on fast motion', () => {
    const horizontalStroke = makeStroke('s1', [
      { x: 50, y: 100, pressure: 0.5, t: 0 },
      { x: 150, y: 100, pressure: 0.5, t: 16 },
    ]);

    // Eraser sweeps vertically across the middle of the horizontal stroke
    const hit = hitTestStroke(horizontalStroke, { x: 100, y: 50 }, { x: 100, y: 150 }, 8);
    expect(hit).toBe(true);
  });

  it('ignores strokes outside the eraser bounding box and radius', () => {
    const strokeA = makeStroke('a', [
      { x: 10, y: 10, pressure: 0.5, t: 0 },
      { x: 40, y: 10, pressure: 0.5, t: 16 },
    ]);
    const strokeB = makeStroke('b', [
      { x: 200, y: 200, pressure: 0.5, t: 0 },
      { x: 260, y: 200, pressure: 0.5, t: 16 },
    ]);

    const hits = findHitStrokeIds([strokeA, strokeB], { x: 210, y: 195 }, { x: 220, y: 205 }, 6);
    expect(hits).toEqual(['b']);
  });

  it('handles single-point tap strokes', () => {
    const dotStroke = makeStroke('dot', [{ x: 80, y: 80, pressure: 0.6, t: 0 }], 6);
    expect(hitTestStroke(dotStroke, { x: 85, y: 80 }, { x: 85, y: 80 }, 8)).toBe(true);
    expect(hitTestStroke(dotStroke, { x: 120, y: 120 }, { x: 125, y: 125 }, 8)).toBe(false);
  });
});
