import { create } from 'zustand';
import type { Stroke } from '../core/canvas/index.ts';
import {
  CognitiveProcessTracker,
  compileTelemetryDigest,
  type CognitiveProcessSnapshot,
  type CompiledTelemetryDigest,
} from '../core/telemetry/index.ts';

const EMPTY_DIGEST = compileTelemetryDigest(
  new CognitiveProcessTracker().getSnapshot(),
);

const pageTrackers = new Map<string, CognitiveProcessTracker>();

function getOrCreateTracker(pageId: string): CognitiveProcessTracker {
  const key = pageId || '__default__';
  let tracker = pageTrackers.get(key);
  if (!tracker) {
    tracker = new CognitiveProcessTracker();
    pageTrackers.set(key, tracker);
  }
  return tracker;
}

export interface TelemetryStoreState {
  readonly activePageId: string;
  readonly showFrictionHeatmap: boolean;
  readonly cellHeatScores: Record<string, number>;
  readonly promptDigest: string;
  readonly hasAnomaly: boolean;
  readonly recentFocusRange: string;
  readonly latestDigest: CompiledTelemetryDigest;

  setShowFrictionHeatmap: (show: boolean) => void;
  toggleFrictionHeatmap: () => void;
  syncActivePage: (pageId: string) => void;
  seedSnapshot: (
    pageId: string,
    snapshot: CognitiveProcessSnapshot,
    now?: number,
  ) => CompiledTelemetryDigest;
  getSnapshotForPage: (pageId: string) => CognitiveProcessSnapshot;
  recordStroke: (
    pageId: string,
    stroke: Stroke,
    width: number,
    height: number,
    timestamp?: number,
  ) => void;
  recordErase: (
    pageId: string,
    strokes: readonly Stroke[],
    width: number,
    height: number,
    timestamp?: number,
  ) => void;
  recordUndo: (
    pageId: string,
    strokes: readonly Stroke[],
    width: number,
    height: number,
    timestamp?: number,
  ) => void;
  resetPage: (pageId: string) => void;
  compileForPage: (pageId: string, now?: number) => CompiledTelemetryDigest;
}

export const useTelemetryStore = create<TelemetryStoreState>((set, get) => {
  const publishDigest = (pageId: string, compiled: CompiledTelemetryDigest) => {
    const state = get();
    if (state.activePageId && state.activePageId !== pageId) {
      return;
    }
    set({
      activePageId: pageId,
      cellHeatScores: compiled.cellHeatScores,
      promptDigest: compiled.promptDigest,
      hasAnomaly: compiled.hasAnomaly,
      recentFocusRange: compiled.recentFocusRange,
      latestDigest: compiled,
    });
  };

  return {
    activePageId: '',
    showFrictionHeatmap: false,
    cellHeatScores: EMPTY_DIGEST.cellHeatScores,
    promptDigest: '',
    hasAnomaly: false,
    recentFocusRange: '',
    latestDigest: EMPTY_DIGEST,

    setShowFrictionHeatmap: (showFrictionHeatmap) => set({ showFrictionHeatmap }),

    toggleFrictionHeatmap: () =>
      set((state) => ({ showFrictionHeatmap: !state.showFrictionHeatmap })),

    syncActivePage: (pageId) => {
      const compiled = getOrCreateTracker(pageId).compileDigest();
      set({
        activePageId: pageId,
        cellHeatScores: compiled.cellHeatScores,
        promptDigest: compiled.promptDigest,
        hasAnomaly: compiled.hasAnomaly,
        recentFocusRange: compiled.recentFocusRange,
        latestDigest: compiled,
      });
    },

    seedSnapshot: (pageId, snapshot, now = Date.now()) => {
      const key = pageId || '__default__';
      const tracker = new CognitiveProcessTracker(snapshot);
      pageTrackers.set(key, tracker);
      const compiled = tracker.compileDigest({ now });
      set({
        activePageId: pageId,
        cellHeatScores: compiled.cellHeatScores,
        promptDigest: compiled.promptDigest,
        hasAnomaly: compiled.hasAnomaly,
        recentFocusRange: compiled.recentFocusRange,
        latestDigest: compiled,
      });
      return compiled;
    },

    recordStroke: (pageId, stroke, width, height, timestamp) => {
      const tracker = getOrCreateTracker(pageId);
      tracker.recordStroke(stroke, width, height, timestamp);
      publishDigest(pageId, tracker.compileDigest({ ...(timestamp !== undefined ? { now: timestamp } : {}) }));
    },

    recordErase: (pageId, strokes, width, height, timestamp = Date.now()) => {
      if (strokes.length === 0) return;
      const tracker = getOrCreateTracker(pageId);
      tracker.recordErase(strokes, width, height, timestamp);
      publishDigest(pageId, tracker.compileDigest({ now: timestamp }));
    },

    recordUndo: (pageId, strokes, width, height, timestamp = Date.now()) => {
      if (strokes.length === 0) return;
      const tracker = getOrCreateTracker(pageId);
      tracker.recordUndo(strokes, width, height, timestamp);
      publishDigest(pageId, tracker.compileDigest({ now: timestamp }));
    },

    resetPage: (pageId) => {
      const tracker = getOrCreateTracker(pageId);
      tracker.reset();
      const state = get();
      if (!state.activePageId || state.activePageId === pageId) {
        set({
          activePageId: pageId,
          cellHeatScores: EMPTY_DIGEST.cellHeatScores,
          promptDigest: '',
          hasAnomaly: false,
          recentFocusRange: '',
          latestDigest: EMPTY_DIGEST,
        });
      }
    },

    compileForPage: (pageId, now = Date.now()) => {
      const tracker = getOrCreateTracker(pageId);
      const compiled = tracker.compileDigest({ now });
      publishDigest(pageId, compiled);
      return compiled;
    },

    getSnapshotForPage: (pageId) => {
      return getOrCreateTracker(pageId).getSnapshot();
    },
  };
});
