import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { computeStrokeBoundingBox } from '../../canvas/eraser.ts';
import type { Stroke } from '../../canvas/types.ts';
import { WorkspaceRepository, createDefaultPage } from '../persistence.ts';

function makeStroke(id: string, pageId: string, createdAt: number): Stroke {
  const points = [
    { x: 10, y: 10, pressure: 0.5, t: 0 },
    { x: 40, y: 40, pressure: 0.6, t: 16 },
  ];
  return {
    id,
    pageId,
    points,
    style: { tool: 'pen', color: '#18181b', size: 4, opacity: 1 },
    bbox: computeStrokeBoundingBox(points, 4),
    createdAt,
  };
}

describe('WorkspaceRepository (IndexedDB)', () => {
  it('initializes a default page on first boot and restores strokes across reload', async () => {
    const fakeIdb = new IDBFactory();

    const repo1 = new WorkspaceRepository(fakeIdb);
    const initial = await repo1.loadWorkspace();
    expect(initial.pages).toHaveLength(1);
    expect(initial.strokes).toEqual([]);
    const page1 = initial.pages[0]!;

    const s1 = makeStroke('s1', page1.id, 100);
    const s2 = makeStroke('s2', page1.id, 200);
    await repo1.applyStrokeDelta({ upserts: [s1, s2], deleteIds: [] });
    await repo1.savePreferences({
      ...initial.preferences,
      theme: 'dark',
      activePageId: page1.id,
    });
    await repo1.close();

    // Simulate full browser reload with a fresh repository instance on the same IDBFactory
    const repo2 = new WorkspaceRepository(fakeIdb);
    const reloaded = await repo2.loadWorkspace();
    expect(reloaded.pages).toHaveLength(1);
    expect(reloaded.activePageId).toBe(page1.id);
    expect(reloaded.preferences.theme).toBe('dark');
    expect(reloaded.strokes.map((s) => s.id)).toEqual(['s1', 's2']);
    await repo2.close();
  });

  it('isolates strokes per page and cleans up strokes on page deletion', async () => {
    const fakeIdb = new IDBFactory();
    const repo = new WorkspaceRepository(fakeIdb);
    const first = await repo.loadWorkspace();
    const page1 = first.pages[0]!;
    const page2 = createDefaultPage(1, '第 2 页');
    await repo.savePage(page2);

    await repo.applyStrokeDelta({
      upserts: [
        makeStroke('p1-s1', page1.id, 10),
        makeStroke('p2-s1', page2.id, 20),
        makeStroke('p2-s2', page2.id, 30),
      ],
      deleteIds: [],
    });

    expect((await repo.loadPageStrokes(page1.id)).map((s) => s.id)).toEqual(['p1-s1']);
    expect((await repo.loadPageStrokes(page2.id)).map((s) => s.id)).toEqual(['p2-s1', 'p2-s2']);

    await repo.deletePageAndStrokes(page2.id);
    expect(await repo.loadPageStrokes(page2.id)).toEqual([]);
    expect((await repo.loadPageStrokes(page1.id)).map((s) => s.id)).toEqual(['p1-s1']);
    await repo.close();
  });
});
