import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';

let useCanvasStore: typeof import('../useCanvasStore.ts').useCanvasStore;

beforeAll(async () => {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    configurable: true,
    writable: true,
  });
  ({ useCanvasStore } = await import('../useCanvasStore.ts'));
});

describe('useCanvasStore.duplicatePage', () => {
  it('duplicates active page with latest post-write strokes and isolates cloned IDs', async () => {
    await useCanvasStore.getState().hydrate();
    const initialPage = useCanvasStore.getState().pages[0]!;

    useCanvasStore.getState().commitStroke([
      { x: 10, y: 20, pressure: 0.5, t: 0 },
      { x: 50, y: 60, pressure: 0.7, t: 16 },
    ]);
    // Kick off duplicatePage while commitStroke writeChain is still pending
    await useCanvasStore.getState().duplicatePage(initialPage.id);

    const state = useCanvasStore.getState();
    expect(state.pages).toHaveLength(2);
    expect(state.activePageId).not.toBe(initialPage.id);
    expect(state.isLoadingPage).toBe(false);
    expect(state.strokes).toHaveLength(1);

    const originalStrokes = await state.loadPageStrokesSnapshot(initialPage.id);
    expect(originalStrokes).toHaveLength(1);
    expect(state.strokes[0]!.id).not.toBe(originalStrokes[0]!.id);
    expect(state.strokes[0]!.pageId).toBe(state.activePageId);
  });

  it('duplicates an active page even when overlapping switchPage has set isLoadingPage', async () => {
    const storeBefore = useCanvasStore.getState();
    const page1Id = storeBefore.pages[0]!.id;
    const page2Id = storeBefore.activePageId;

    // Trigger switchPage to page1Id (sets activePageId=page1Id, isLoadingPage=true, strokes=[])
    // and immediately duplicate page1Id before switchPage finishes loading strokes
    const switchPromise = useCanvasStore.getState().switchPage(page1Id);
    await useCanvasStore.getState().duplicatePage(page1Id);
    await switchPromise;

    const after = useCanvasStore.getState();
    expect(after.pages).toHaveLength(3);
    expect(after.activePageId).not.toBe(page1Id);
    expect(after.activePageId).not.toBe(page2Id);
    expect(after.isLoadingPage).toBe(false);
    // Must have loaded page1Id strokes from IndexedDB rather than copying empty loading strokes[]
    expect(after.strokes).toHaveLength(1);
  });

  it('manages bounded viewport zoom/pan and fits canonical pages on switchPage', async () => {
    const store = useCanvasStore.getState();
    store.setViewportSize({ width: 1000, height: 800 });
    store.setPagePaperSize(1000, 800);
    store.resetViewport();

    store.zoomAtScreenPoint(2.0, 250, 200);
    expect(useCanvasStore.getState().viewport).toEqual({
      scale: 2.0,
      offsetX: -250,
      offsetY: -200,
    });

    // Pan past boundary -> strictly clamped to panMargin (40px)
    store.panByDelta(5000, 5000);
    expect(useCanvasStore.getState().viewport).toEqual({
      scale: 2.0,
      offsetX: 40,
      offsetY: 40,
    });

    // Switch back to page1 (still 1280x720) -> auto-fits cleanly inside 1000x800 viewport
    const page1Id = useCanvasStore.getState().pages[0]!.id;
    const prevPageId = useCanvasStore.getState().activePageId;
    await store.switchPage(page1Id);
    expect(useCanvasStore.getState().viewport).toEqual({
      scale: 0.78125,
      offsetX: 0,
      offsetY: 118.75,
    });

    // Switch back to the 1000x800 page -> restores 1:1 exact fit
    await store.switchPage(prevPageId);
    expect(useCanvasStore.getState().viewport).toEqual({
      scale: 1.0,
      offsetX: 0,
      offsetY: 0,
    });
  });

  it('imports, transforms, duplicates, and removes screenshot reference images cleanly', async () => {
    const store = useCanvasStore.getState();
    store.setViewportSize({ width: 1280, height: 720 });
    await store.createPage({ title: 'Screenshot Page', pageWidth: 1280, pageHeight: 720 });

    const pageId = useCanvasStore.getState().activePageId;
    const imported = store.importPageImage({
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      naturalWidth: 1600,
      naturalHeight: 900,
      name: 'geometry-problem.png',
    });

    expect(imported).not.toBeNull();
    expect(imported!.width).toBeLessThanOrEqual(1280);
    expect(imported!.height).toBeLessThanOrEqual(720);

    // Update position & opacity
    store.updatePageImage(imported!.id, { x: 100, y: 120, opacity: 0.5 }, pageId, true);
    const updatedPage = useCanvasStore.getState().pages.find((p) => p.id === pageId);
    expect(updatedPage?.referenceImages).toHaveLength(1);
    expect(updatedPage?.referenceImages?.[0]?.opacity).toBe(0.5);
    expect(updatedPage?.referenceImages?.[0]?.x).toBe(100);

    // Fit restores aspect-centered dimensions
    store.fitPageImage(imported!.id, 0.84, pageId);
    const fittedPage = useCanvasStore.getState().pages.find((p) => p.id === pageId);
    expect(fittedPage?.referenceImages?.[0]?.x).toBeGreaterThan(80);

    // Duplicate clones imported screenshots with fresh IDs
    await store.duplicatePage(pageId);
    const dupState = useCanvasStore.getState();
    const dupPage = dupState.pages.find((p) => p.id === dupState.activePageId);
    expect(dupPage?.referenceImages).toHaveLength(1);
    expect(dupPage?.referenceImages?.[0]?.id).not.toBe(imported!.id);

    // Remove cleans active page screenshot list
    dupState.removePageImage(dupPage!.referenceImages![0]!.id);
    const afterRemove = useCanvasStore
      .getState()
      .pages.find((p) => p.id === dupState.activePageId);
    expect(afterRemove?.referenceImages ?? []).toHaveLength(0);
  });

  it('persists active AI sessions across reload simulation and cleans them up on clearCurrentPage', async () => {
    const { useAiTraceStore } = await import('../useAiTraceStore.ts');
    const store = useCanvasStore.getState();
    const activePageId = store.activePageId;

    useAiTraceStore.getState().loadDemoTrace({
      pageId: activePageId,
      width: 1280,
      height: 720,
    });
    expect(useAiTraceStore.getState().sessionsByPage[activePageId]).toBeDefined();

    // Wait briefly for shared IndexedDB write to flush, then verify persistence via loadAllTraceSessions
    await new Promise((r) => setTimeout(r, 30));
    const { getSharedWorkspaceRepository } = await import('../../core/storage/index.ts');
    const savedSessions = await getSharedWorkspaceRepository().loadAllTraceSessions();
    expect(savedSessions.some((s) => s.pageId === activePageId)).toBe(true);

    // Clearing the current canvas page must also purge active AI trace session & IDB record
    store.clearCurrentPage();
    expect(useAiTraceStore.getState().sessionsByPage[activePageId]).toBeUndefined();
    await new Promise((r) => setTimeout(r, 30));
    const remainingSessions = await getSharedWorkspaceRepository().loadAllTraceSessions();
    expect(remainingSessions.some((s) => s.pageId === activePageId)).toBe(false);
  });
});
