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
});
