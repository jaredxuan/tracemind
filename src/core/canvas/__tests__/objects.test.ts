import { describe, expect, it } from 'vitest';
import { exportPageToSvgString, parseWorkspaceBackupBundle } from '../../export/canvasExport.ts';
import { createDefaultPage } from '../../storage/index.ts';
import {
  HistoryManager,
  TransformStrokesCommand,
  createShapeStroke,
  createTextStroke,
  findObjectsInMarquee,
  getSelectionBounds,
  hitTestSelectableObject,
  hitTestStroke,
  resizeStrokeObject,
  translateStrokeObject,
  tryRecognizeHoldShape,
  updateLineEndpointStroke,
  updateTextStrokeContent,
  type Stroke,
  type StrokePoint,
} from '../index.ts';

describe('Whiteboard Objects, Gestures & Transform Geometry', () => {
  it('creates shifted square rects and 15-degree snapped arrows accurately', () => {
    const rect = createShapeStroke({
      pageId: 'p1',
      kind: 'rect',
      start: { x: 100, y: 100 },
      end: { x: 220, y: 150 },
      color: '#18181b',
      strokeWidth: 3,
      shiftKey: true,
    });
    expect(rect.shape?.kind).toBe('rect');
    expect(rect.shape?.width).toBe(120);
    expect(rect.shape?.height).toBe(120);

    const arrow = createShapeStroke({
      pageId: 'p1',
      kind: 'arrow',
      start: { x: 50, y: 50 },
      end: { x: 150, y: 54 },
      color: '#1d4ed8',
      strokeWidth: 4,
      shiftKey: true,
    });
    expect(arrow.shape?.kind).toBe('arrow');
    expect(Math.abs(arrow.shape?.height ?? 99)).toBeLessThan(0.5);
  });

  it('hit-tests hollow shape borders vs filled shapes, text boxes, and line segments', () => {
    const rect = createShapeStroke({
      pageId: 'p1',
      kind: 'rect',
      start: { x: 100, y: 100 },
      end: { x: 300, y: 240 },
      color: '#18181b',
      strokeWidth: 3,
    });
    const text = createTextStroke({
      pageId: 'p1',
      text: '勾股定理\na^2 + b^2 = c^2',
      x: 160,
      y: 160,
      fontSize: 18,
      color: '#18181b',
    });

    // Clicking empty hollow center skips unfilled rect, hits border when on edge
    expect(hitTestSelectableObject([rect], { x: 200, y: 170 }, 8)).toBeNull();
    expect(hitTestSelectableObject([rect], { x: 102, y: 150 }, 8)?.id).toBe(rect.id);
    // Text inside hollow rect hits topmost text cleanly
    expect(hitTestSelectableObject([rect, text], { x: 175, y: 170 }, 6)?.id).toBe(text.id);

    // Filled rect hits interior cleanly
    const filledRect = createShapeStroke({
      pageId: 'p1',
      kind: 'ellipse',
      start: { x: 400, y: 100 },
      end: { x: 520, y: 220 },
      color: '#dc2626',
      strokeWidth: 3,
      filled: true,
    });
    expect(hitTestSelectableObject([filledRect], { x: 460, y: 160 }, 6)?.id).toBe(filledRect.id);
  });

  it('supports marquee lookup, translation, proportional resizing, line endpoint snap, and eraser hits', () => {
    const line = createShapeStroke({
      pageId: 'p1',
      kind: 'line',
      start: { x: 20, y: 20 },
      end: { x: 120, y: 20 },
      color: '#18181b',
      strokeWidth: 3,
    });
    const moved = translateStrokeObject(line, 40, 60);
    expect(moved.shape?.x).toBe(60);
    expect(moved.shape?.y).toBe(80);

    const endpointMoved = updateLineEndpointStroke(moved, 'end', { x: 160, y: 180 }, true);
    expect(Math.round(endpointMoved.shape?.height ?? 0)).toBe(100);

    const text = createTextStroke({
      pageId: 'p1',
      text: 'Vertex A',
      x: 300,
      y: 300,
      fontSize: 20,
      color: '#18181b',
    });
    const edited = updateTextStrokeContent(text, 'Vertex B\nPrime');
    expect(edited.textAnnotation?.text).toContain('Prime');

    const marqueeHits = findObjectsInMarquee([moved, edited], {
      minX: 50,
      minY: 70,
      maxX: 200,
      maxY: 200,
    });
    expect(marqueeHits.map((s) => s.id)).toEqual([moved.id]);

    const box = getSelectionBounds([moved]);
    expect(box).not.toBeNull();
    const resized = resizeStrokeObject(moved, box!, {
      minX: box!.minX,
      minY: box!.minY,
      maxX: box!.maxX + 100,
      maxY: box!.maxY + 40,
    });
    expect(resized.shape?.width).toBeGreaterThan(moved.shape!.width);

    // Eraser sweeps both text and geometric shapes
    expect(hitTestStroke(edited, { x: 310, y: 310 }, { x: 320, y: 312 }, 12)).toBe(true);
    expect(hitTestStroke(moved, { x: 80, y: 76 }, { x: 80, y: 84 }, 10)).toBe(true);
  });

  it('undoes and redoes object edits cleanly through TransformStrokesCommand', () => {
    const history = new HistoryManager();
    const original = createShapeStroke({
      pageId: 'p1',
      kind: 'rect',
      start: { x: 40, y: 40 },
      end: { x: 140, y: 100 },
      color: '#18181b',
      strokeWidth: 3,
    });
    const moved = translateStrokeObject(original, 80, 50);

    const cmd = new TransformStrokesCommand('p1', [original], [moved], 'Move rect');
    const res1 = history.execute(cmd, [original]);
    expect(res1.strokes[0]?.shape?.x).toBe(120);

    const resUndo = history.undo('p1', res1.strokes);
    expect(resUndo?.strokes[0]?.shape?.x).toBe(40);

    const resRedo = history.redo('p1', resUndo!.strokes);
    expect(resRedo?.strokes[0]?.shape?.x).toBe(120);
  });

  it('recognizes line, circle, and rectangle in Hold-to-Shape and rejects random scribbles', () => {
    const style = { tool: 'pen' as const, color: '#18181b', size: 4, opacity: 1 };

    // Straight horizontal-ish line
    const linePts: StrokePoint[] = Array.from({ length: 12 }, (_, i) => ({
      x: 100 + i * 16,
      y: 200 + (i % 2 === 0 ? 1 : -1),
      pressure: 0.5,
      t: i * 16,
    }));
    expect(tryRecognizeHoldShape(linePts, style, 'p1')?.shape?.kind).toBe('line');

    // Circular closed loop
    const circlePts: StrokePoint[] = Array.from({ length: 28 }, (_, i) => {
      const a = (i / 27) * Math.PI * 2;
      return {
        x: 300 + Math.cos(a) * 60,
        y: 300 + Math.sin(a) * 60,
        pressure: 0.5,
        t: i * 16,
      };
    });
    expect(tryRecognizeHoldShape(circlePts, style, 'p1')?.shape?.kind).toBe('ellipse');

    // Rectangular closed loop
    const rectPts: StrokePoint[] = [];
    for (let i = 0; i < 6; i += 1) rectPts.push({ x: 100 + i * 24, y: 100, pressure: 0.5, t: i });
    for (let i = 0; i < 6; i += 1) rectPts.push({ x: 220, y: 100 + i * 16, pressure: 0.5, t: 10 + i });
    for (let i = 0; i < 6; i += 1) rectPts.push({ x: 220 - i * 24, y: 180, pressure: 0.5, t: 20 + i });
    for (let i = 0; i <= 6; i += 1) rectPts.push({ x: 100, y: 180 - i * 16, pressure: 0.5, t: 30 + i });
    expect(tryRecognizeHoldShape(rectPts, style, 'p1')?.shape?.kind).toBe('rect');

    // Open zig-zag scribble must NOT falsely snap
    const zigzagPts: StrokePoint[] = Array.from({ length: 12 }, (_, i) => ({
      x: 40 + i * 18,
      y: 80 + (i % 2 === 0 ? -35 : 35),
      pressure: 0.5,
      t: i * 16,
    }));
    expect(tryRecognizeHoldShape(zigzagPts, style, 'p1')).toBeNull();
  });

  it('exports crisp vector shapes & multiline text to SVG and round-trips through JSON backup', () => {
    const page = createDefaultPage(0, '白板测试', 'dots', null, 1280, 720);
    const objects: Stroke[] = [
      createShapeStroke({
        pageId: page.id,
        kind: 'rect',
        start: { x: 80, y: 60 },
        end: { x: 260, y: 160 },
        color: '#18181b',
        strokeWidth: 3,
        filled: true,
      }),
      createShapeStroke({
        pageId: page.id,
        kind: 'arrow',
        start: { x: 260, y: 110 },
        end: { x: 400, y: 110 },
        color: '#2563eb',
        strokeWidth: 3,
      }),
      createTextStroke({
        pageId: page.id,
        text: 'Line 1\nLine 2',
        x: 420,
        y: 90,
        fontSize: 18,
        color: '#dc2626',
      }),
    ];

    const svg = exportPageToSvgString({
      width: 1280,
      height: 720,
      strokes: objects,
      background: 'dots',
      theme: 'light',
      includeBackground: true,
    });
    expect(svg).toContain('<rect ');
    expect(svg).toContain('<line ');
    expect(svg).toContain('<tspan ');

    const backupJson = JSON.stringify({
      format: 'tracemind-backup',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      scope: 'page',
      pages: [{ page, strokes: objects }],
    });
    const parsed = parseWorkspaceBackupBundle(backupJson);
    expect(parsed.pages[0]?.strokes[0]?.shape?.kind).toBe('rect');
    expect(parsed.pages[0]?.strokes[0]?.shape?.filled).toBe(true);
    expect(parsed.pages[0]?.strokes[1]?.shape?.kind).toBe('arrow');
    expect(parsed.pages[0]?.strokes[2]?.textAnnotation?.align).toBe('left');
  });
});
