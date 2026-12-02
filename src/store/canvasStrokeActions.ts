import type { StoreApi } from 'zustand';
import {
  AddStrokeCommand,
  AddStrokesCommand,
  ClearPageCommand,
  EraseStrokesCommand,
  HistoryManager,
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
  TransformStrokesCommand,
  computeStrokeBoundingBox,
  translateStrokeObject,
  type IndexedStrokeSnapshot,
  type StorageDelta,
  type Stroke,
} from '../core/canvas/index.ts';
import { useAiTraceStore } from './useAiTraceStore.ts';
import type { CanvasStoreState } from './useCanvasStore.ts';

type SetCanvasState = StoreApi<CanvasStoreState>['setState'];
type GetCanvasState = StoreApi<CanvasStoreState>['getState'];

export interface CanvasStrokeActionsDeps {
  readonly historyManager: HistoryManager;
  readonly persistDelta: (delta: StorageDelta) => void;
}

export function createCanvasStrokeActions(
  set: SetCanvasState,
  get: GetCanvasState,
  deps: CanvasStrokeActionsDeps,
): Pick<
  CanvasStoreState,
  | 'commitStroke'
  | 'commitStrokeObject'
  | 'updateStrokesBatch'
  | 'duplicateStrokesByIds'
  | 'commitBatchStrokes'
  | 'eraseStrokesByIds'
  | 'clearCurrentPage'
  | 'undo'
  | 'redo'
> {
  const { historyManager, persistDelta } = deps;

  return {
    commitStroke: (points) => {
      if (points.length === 0) {
        return;
      }

      const state = get();
      const tool = state.activeTool === 'highlighter' ? 'highlighter' : 'pen';
      const color = tool === 'highlighter' ? state.highlighterColor : state.penColor;
      const size = state.toolSizes[tool];
      const opacity = PEN_HIGHLIGHTER_DEFAULT_OPACITY[tool];

      const stroke: Stroke = {
        id: crypto.randomUUID(),
        pageId: state.activePageId,
        points: [...points],
        style: {
          tool,
          color,
          size,
          opacity,
        },
        bbox: computeStrokeBoundingBox(points, size),
        createdAt: Date.now(),
      };

      const command = new AddStrokeCommand(stroke);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    commitStrokeObject: (stroke) => {
      const state = get();
      const normalized =
        stroke.pageId === state.activePageId
          ? stroke
          : { ...stroke, pageId: state.activePageId };
      const command = new AddStrokeCommand(normalized);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    updateStrokesBatch: (nextStrokes, label = 'Transform objects') => {
      if (nextStrokes.length === 0) return;
      const state = get();
      const nextById = new Map(nextStrokes.map((s) => [s.id, s]));
      const beforeStrokes = state.strokes.filter((s) => nextById.has(s.id));
      if (beforeStrokes.length === 0) return;

      const command = new TransformStrokesCommand(
        state.activePageId,
        beforeStrokes,
        nextStrokes,
        label,
      );
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    duplicateStrokesByIds: (ids, offset = 20) => {
      if (ids.length === 0) return [];
      const state = get();
      const idSet = new Set(ids);
      const sources = state.strokes.filter((s) => idSet.has(s.id));
      if (sources.length === 0) return [];

      const now = Date.now();
      const copies = sources.map((src, idx) => {
        const shifted = translateStrokeObject(src, offset, offset);
        return {
          ...shifted,
          id: crypto.randomUUID(),
          createdAt: now + idx,
        };
      });

      const command = new AddStrokesCommand(state.activePageId, copies, 'Duplicate objects');
      const result = historyManager.execute(command, state.strokes);
      const nextIds = copies.map((c) => c.id);

      set({
        strokes: result.strokes,
        selectedStrokeIds: nextIds,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
      return nextIds;
    },

    commitBatchStrokes: (batchStrokes, label = 'Commit AI annotations') => {
      if (batchStrokes.length === 0) {
        return;
      }
      const state = get();
      const normalized = batchStrokes.map((s) =>
        s.pageId === state.activePageId ? s : { ...s, pageId: state.activePageId },
      );

      const command = new AddStrokesCommand(state.activePageId, normalized, label);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    eraseStrokesByIds: (ids) => {
      if (ids.length === 0) {
        return;
      }

      const state = get();
      const idSet = new Set(ids);
      const targets: IndexedStrokeSnapshot[] = [];

      state.strokes.forEach((stroke, index) => {
        if (idSet.has(stroke.id)) {
          targets.push({ index, stroke });
        }
      });

      if (targets.length === 0) {
        return;
      }

      const command = new EraseStrokesCommand(state.activePageId, targets);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        selectedStrokeIds: state.selectedStrokeIds.filter((id) => !idSet.has(id)),
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    clearCurrentPage: () => {
      const state = get();
      useAiTraceStore.getState().clearPageTrace(state.activePageId);
      set({ focusSelection: null });
      if (state.strokes.length === 0) {
        return;
      }

      const command = new ClearPageCommand(state.activePageId, state.strokes);
      const result = historyManager.execute(command, state.strokes);

      set({
        strokes: result.strokes,
        selectedStrokeIds: [],
        editingTextStrokeId: null,
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    undo: () => {
      const state = get();
      const result = historyManager.undo(state.activePageId, state.strokes);
      if (!result) {
        return;
      }

      const remainingIds = new Set(result.strokes.map((s) => s.id));
      set({
        strokes: result.strokes,
        selectedStrokeIds: state.selectedStrokeIds.filter((id) => remainingIds.has(id)),
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },

    redo: () => {
      const state = get();
      const result = historyManager.redo(state.activePageId, state.strokes);
      if (!result) {
        return;
      }

      const remainingIds = new Set(result.strokes.map((s) => s.id));
      set({
        strokes: result.strokes,
        selectedStrokeIds: state.selectedStrokeIds.filter((id) => remainingIds.has(id)),
        canUndo: historyManager.canUndo(state.activePageId),
        canRedo: historyManager.canRedo(state.activePageId),
      });

      persistDelta(result.delta);
    },
  };
}
