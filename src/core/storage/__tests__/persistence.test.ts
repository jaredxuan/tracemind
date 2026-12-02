import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { computeStrokeBoundingBox } from '../../canvas/eraser.ts';
import type { Stroke } from '../../canvas/types.ts';
import {
  WorkspaceRepository,
  createDefaultFolder,
  createDefaultPage,
} from '../persistence.ts';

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

    const page3 = createDefaultPage(2, '导入测试页', 'grid');
    await repo.importPagesWithStrokes([
      { page: page3, strokes: [makeStroke('p3-s1', page3.id, 50)] },
    ]);
    const grouped = await repo.loadAllStrokesGroupedByPage();
    expect(grouped[page1.id]?.map((s) => s.id)).toEqual(['p1-s1']);
    expect(grouped[page3.id]?.map((s) => s.id)).toEqual(['p3-s1']);
    await repo.close();
  });

  it('smoothly migrates legacy v1 pages without folders and moves child pages to root when deleting non-empty folders', async () => {
    const fakeIdb = new IDBFactory();

    // Seed a legacy v1 database lacking the `folders` object store and `folderId` field
    await new Promise<void>((resolve, reject) => {
      const req = fakeIdb.open('tracemind-db', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        const pages = db.createObjectStore('pages', { keyPath: 'id' });
        pages.createIndex('by_order', 'order', { unique: false });
        const strokes = db.createObjectStore('strokes', { keyPath: 'id' });
        strokes.createIndex('by_pageId', 'pageId', { unique: false });
        db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['pages', 'strokes'], 'readwrite');
        tx.objectStore('pages').put({
          id: 'legacy-p1',
          title: '旧版无文件夹页',
          order: 0,
          background: 'dots',
          createdAt: 10,
          updatedAt: 10,
        });
        tx.objectStore('strokes').put(makeStroke('legacy-s1', 'legacy-p1', 15));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const repo = new WorkspaceRepository(fakeIdb);
    const loaded = await repo.loadWorkspace();
    expect(loaded.folders).toEqual([]);
    expect(loaded.pages).toHaveLength(1);
    expect(loaded.pages[0]?.folderId).toBeNull();
    expect(loaded.strokes.map((s) => s.id)).toEqual(['legacy-s1']);

    // Create a folder, move legacy page into it, then delete the non-empty folder
    const folder = createDefaultFolder(0, '高数笔记本');
    await repo.saveFolder(folder);
    await repo.savePage({ ...loaded.pages[0]!, folderId: folder.id });

    const withFolder = await repo.loadWorkspace();
    expect(withFolder.folders).toHaveLength(1);
    expect(withFolder.pages[0]?.folderId).toBe(folder.id);

    // Deleting non-empty folder MUST keep the page & strokes alive at root (`folderId: null`)
    await repo.deleteFolderAndMovePagesToRoot(folder.id);
    const afterDelete = await repo.loadWorkspace();
    expect(afterDelete.folders).toEqual([]);
    expect(afterDelete.pages).toHaveLength(1);
    expect(afterDelete.pages[0]?.folderId).toBeNull();
    expect((await repo.loadPageStrokes('legacy-p1')).map((s) => s.id)).toEqual(['legacy-s1']);
    await repo.close();
  });

  it('persists, reloads, and cleans up AI trace sessions with follow-up turns across DB restarts', async () => {
    const fakeIdb = new IDBFactory();
    const repo1 = new WorkspaceRepository(fakeIdb);
    const init = await repo1.loadWorkspace();
    const page1 = init.pages[0]!;
    const page2 = createDefaultPage(1, '追问持久化页');
    await repo1.savePage(page2);

    await repo1.saveTraceSession({
      pageId: page1.id,
      snapshotWidth: 1280,
      snapshotHeight: 720,
      result: {
        provider: 'gemini',
        mode: 'stem-solver',
        model: 'gemini-2.5-flash',
        diagnosis: '保留公式 $AH = 6$ 与锚点信息',
        traceAnchors: [
          {
            id: 'a1',
            number: 1,
            x: 320,
            y: 260,
            radius: 36,
            title: '关键垂足 H',
            detail: '过点 $A$ 向 $BC$ 引垂线。',
            stepIndex: 0,
            tier: 1,
          },
        ],
        tracePaths: [],
        traceLabels: [],
      },
      baselineStrokeIds: ['base-1'],
      createdAt: 1000,
      followUpHistory: [
        {
          id: 'u1',
          role: 'user',
          text: '为什么垂直？',
          anchorNumber: 1,
          createdAt: 1010,
        },
        {
          id: 'a1',
          role: 'assistant',
          text: '因为定义高线垂直底边 $BC$。',
          anchorNumber: 1,
          createdAt: 1011,
        },
      ],
      updatedAt: 1011,
    });

    await repo1.saveTraceSession({
      pageId: page2.id,
      snapshotWidth: 1280,
      snapshotHeight: 720,
      result: {
        provider: 'deepseek',
        mode: 'qa-annotate',
        model: 'deepseek-chat',
        diagnosis: '第二页会话',
        traceAnchors: [],
        tracePaths: [],
        traceLabels: [],
      },
      baselineStrokeIds: [],
      createdAt: 2000,
      updatedAt: 2000,
    });
    await repo1.close();

    // Reload from same IndexedDB instance
    const repo2 = new WorkspaceRepository(fakeIdb);
    const reloaded = await repo2.loadWorkspace();
    expect(reloaded.traceSessions).toHaveLength(2);
    const p1Session = reloaded.traceSessions.find((s) => s.pageId === page1.id);
    expect(p1Session?.result.diagnosis).toContain('$AH = 6$');
    expect(p1Session?.result.traceAnchors).toHaveLength(1);
    expect(p1Session?.followUpHistory).toHaveLength(2);

    // Deleting a trace session or deleting a page removes persisted session cleanly
    await repo2.deleteTraceSession(page1.id);
    expect((await repo2.loadAllTraceSessions()).map((s) => s.pageId)).toEqual([page2.id]);

    await repo2.deletePageAndStrokes(page2.id);
    expect(await repo2.loadAllTraceSessions()).toEqual([]);
    await repo2.close();
  });
});
