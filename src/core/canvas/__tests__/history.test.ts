import { describe, expect, it } from 'vitest';
import { computeStrokeBoundingBox } from '../eraser.ts';
import {
  AddStrokeCommand,
  ClearPageCommand,
  EraseStrokesCommand,
  HistoryManager,
} from '../history.ts';
import type { Stroke } from '../types.ts';

function createSampleStroke(id: string, pageId = 'page-1', x = 10): Stroke {
  const points = [
    { x, y: 10, pressure: 0.5, t: 0 },
    { x: x + 20, y: 20, pressure: 0.6, t: 16 },
  ];
  return {
    id,
    pageId,
    points,
    style: { tool: 'pen', color: '#18181b', size: 4, opacity: 1 },
    bbox: computeStrokeBoundingBox(points, 4),
    createdAt: Date.now(),
  };
}

describe('HistoryManager & Canvas Commands', () => {
  it('supports execute, undo, redo and resets redo stack on new branch', () => {
    const history = new HistoryManager();
    const s1 = createSampleStroke('s1');
    const s2 = createSampleStroke('s2');
    const s3 = createSampleStroke('s3');

    let strokes: Stroke[] = [];
    strokes = history.execute(new AddStrokeCommand(s1), strokes).strokes;
    strokes = history.execute(new AddStrokeCommand(s2), strokes).strokes;
    expect(strokes.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(history.canUndo('page-1')).toBe(true);
    expect(history.canRedo('page-1')).toBe(false);

    const undone = history.undo('page-1', strokes);
    expect(undone?.strokes.map((s) => s.id)).toEqual(['s1']);
    expect(undone?.delta.deleteIds).toEqual(['s2']);
    strokes = undone!.strokes;
    expect(history.canRedo('page-1')).toBe(true);

    // Branching with s3 clears redo history
    strokes = history.execute(new AddStrokeCommand(s3), strokes).strokes;
    expect(strokes.map((s) => s.id)).toEqual(['s1', 's3']);
    expect(history.canRedo('page-1')).toBe(false);

    // Undo then redo s3
    strokes = history.undo('page-1', strokes)!.strokes;
    expect(strokes.map((s) => s.id)).toEqual(['s1']);
    const redone = history.redo('page-1', strokes)!;
    expect(redone.strokes.map((s) => s.id)).toEqual(['s1', 's3']);
    expect(redone.delta.upserts.map((s) => s.id)).toEqual(['s3']);
  });

  it('restores erased strokes at their exact original z-order indices', () => {
    const history = new HistoryManager();
    const s1 = createSampleStroke('s1');
    const s2 = createSampleStroke('s2');
    const s3 = createSampleStroke('s3');
    let strokes = [s1, s2, s3];

    const eraseRes = history.execute(
      new EraseStrokesCommand('page-1', [
        { index: 0, stroke: s1 },
        { index: 2, stroke: s3 },
      ]),
      strokes,
    );
    strokes = eraseRes.strokes;
    expect(strokes.map((s) => s.id)).toEqual(['s2']);
    expect(eraseRes.delta.deleteIds).toEqual(['s1', 's3']);

    const undoRes = history.undo('page-1', strokes)!;
    expect(undoRes.strokes.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    expect(undoRes.delta.upserts.map((s) => s.id)).toEqual(['s1', 's3']);
  });

  it('isolates history stacks per page and supports ClearPageCommand undo', () => {
    const history = new HistoryManager();
    const p1s1 = createSampleStroke('p1s1', 'page-1');
    const p2s1 = createSampleStroke('p2s1', 'page-2');

    let p1Strokes = history.execute(new AddStrokeCommand(p1s1), []).strokes;
    const p2Strokes = history.execute(new AddStrokeCommand(p2s1), []).strokes;

    p1Strokes = history.execute(new ClearPageCommand('page-1', p1Strokes), p1Strokes).strokes;
    expect(p1Strokes).toEqual([]);
    expect(p2Strokes.map((s) => s.id)).toEqual(['p2s1']);

    p1Strokes = history.undo('page-1', p1Strokes)!.strokes;
    expect(p1Strokes.map((s) => s.id)).toEqual(['p1s1']);
  });

  it('evicts oldest command beyond maxDepth', () => {
    const history = new HistoryManager(2);
    let strokes: Stroke[] = [];
    strokes = history.execute(new AddStrokeCommand(createSampleStroke('s1')), strokes).strokes;
    strokes = history.execute(new AddStrokeCommand(createSampleStroke('s2')), strokes).strokes;
    strokes = history.execute(new AddStrokeCommand(createSampleStroke('s3')), strokes).strokes;

    strokes = history.undo('page-1', strokes)!.strokes;
    strokes = history.undo('page-1', strokes)!.strokes;
    expect(strokes.map((s) => s.id)).toEqual(['s1']);
    expect(history.undo('page-1', strokes)).toBeNull();
  });
});
