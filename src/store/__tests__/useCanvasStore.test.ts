import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';

let useCanvasStore: typeof import('../useCanvasStore.ts').useCanvasStore;
let useTelemetryStore: typeof import('../useTelemetryStore.ts').useTelemetryStore;

beforeAll(async () => {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    configurable: true,
    writable: true,
  });
  ({ useCanvasStore } = await import('../useCanvasStore.ts'));
  ({ useTelemetryStore } = await import('../useTelemetryStore.ts'));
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

  it('manages bounded viewport zoom/pan and resets viewport to 100% when switching pages', async () => {
    const store = useCanvasStore.getState();
    store.setViewportSize({ width: 1000, height: 800 });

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

    // Switch page -> auto resets viewport to 100% centered
    const page1Id = useCanvasStore.getState().pages[0]!.id;
    await store.switchPage(page1Id);
    expect(useCanvasStore.getState().viewport).toEqual({
      scale: 1.0,
      offsetX: 0,
      offsetY: 0,
    });
  });

  it('tracks undo/erase telemetry in memory and resets on clearCurrentPage and switchPage', async () => {
    const store = useCanvasStore.getState();
    store.setViewportSize({ width: 1000, height: 1000 });
    expect(useCanvasStore.getState().includeTelemetryDigest).toBe(true);
    expect(useTelemetryStore.getState().showFrictionHeatmap).toBe(false);

    // Draw & Undo twice in C4 (250, 350) -> triggers high-friction undo hotzone
    store.commitStroke([
      { x: 240, y: 340, pressure: 0.5, t: 0 },
      { x: 260, y: 360, pressure: 0.5, t: 20 },
    ]);
    store.undo();

    store.commitStroke([
      { x: 245, y: 345, pressure: 0.5, t: 0 },
      { x: 265, y: 365, pressure: 0.5, t: 20 },
    ]);
    store.undo();

    expect(useTelemetryStore.getState().hasAnomaly).toBe(true);
    expect(useTelemetryStore.getState().promptDigest).toContain('C4');
    expect(useTelemetryStore.getState().cellHeatScores['C4']).toBeGreaterThanOrEqual(0.55);

    // Draw one stroke then clearCurrentPage -> resets telemetry
    store.commitStroke([
      { x: 240, y: 340, pressure: 0.5, t: 0 },
      { x: 260, y: 360, pressure: 0.5, t: 20 },
    ]);
    store.clearCurrentPage();
    expect(useTelemetryStore.getState().hasAnomaly).toBe(false);
    expect(useTelemetryStore.getState().promptDigest).toBe('');
  });
});
