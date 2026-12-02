import { useCallback, useMemo, useRef, useState } from 'react';
import {
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
  createShapeStroke,
  createTextStroke,
  findObjectsInMarquee,
  hitTestSelectableObject,
  isBoxShape,
  isShapeTool,
  normalizeDragBox,
  snapLineEndpoint,
  translateStrokeObject,
  updateTextStrokeContent,
  type BoundingBox,
  type CanvasShapeData,
  type PageReferenceImage,
  type Point,
  type ShapeKind,
  type Stroke,
  type StrokePoint,
  type StrokeStyle,
  type ViewportState,
} from '../core/canvas/index.ts';
import type { ActiveTextDraft } from '../components/CanvasTextEditor.tsx';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { useHoldToShape } from './useHoldToShape.ts';

export interface LiveOverlaySnapshot {
  readonly liveShape: CanvasShapeData | null;
  readonly liveShapeStyle: StrokeStyle | null;
  readonly marqueeBox: BoundingBox | null;
}

export interface UseCanvasObjectInteractionsOptions {
  readonly activePageId: string;
  readonly strokes: readonly Stroke[];
  readonly referenceImages: readonly PageReferenceImage[] | undefined;
  readonly penColor: string;
  readonly penSize: number;
  readonly shapeSize: number;
  readonly viewport: ViewportState;
  readonly getStrokePoints: () => readonly StrokePoint[];
  readonly getActiveStrokeStyle: () => StrokeStyle;
  readonly onScheduleLiveRedraw: () => void;
  readonly onRedrawCommitted: () => void;
}

function findHitReferenceImage(
  images: readonly PageReferenceImage[] | undefined,
  pt: Point,
): PageReferenceImage | null {
  if (!images || images.length === 0) return null;
  for (let i = images.length - 1; i >= 0; i -= 1) {
    const img = images[i];
    if (!img) continue;
    if (
      pt.x >= img.x &&
      pt.x <= img.x + img.width &&
      pt.y >= img.y &&
      pt.y <= img.y + img.height
    ) {
      return img;
    }
  }
  return null;
}

export function useCanvasObjectInteractions(options: UseCanvasObjectInteractionsOptions) {
  const {
    activePageId,
    strokes,
    referenceImages,
    penColor,
    penSize,
    shapeSize,
    viewport,
    getStrokePoints,
    getActiveStrokeStyle,
    onScheduleLiveRedraw,
    onRedrawCommitted,
  } = options;

  const setTool = useCanvasStore((s) => s.setTool);
  const commitStrokeObject = useCanvasStore((s) => s.commitStrokeObject);
  const updateStrokesBatch = useCanvasStore((s) => s.updateStrokesBatch);
  const eraseStrokesByIds = useCanvasStore((s) => s.eraseStrokesByIds);
  const setSelectedStrokeIds = useCanvasStore((s) => s.setSelectedStrokeIds);
  const clearSelectedStrokes = useCanvasStore((s) => s.clearSelectedStrokes);
  const setEditingTextStrokeId = useCanvasStore((s) => s.setEditingTextStrokeId);
  const setSelectedImageId = useCanvasStore((s) => s.setSelectedImageId);
  const setImageEditMode = useCanvasStore((s) => s.setImageEditMode);

  const [textDraft, setTextDraft] = useState<ActiveTextDraft | null>(null);
  const textDraftRef = useRef<ActiveTextDraft | null>(null);
  textDraftRef.current = textDraft;

  const [previewOverrides, setPreviewOverrides] = useState<ReadonlyMap<string, Stroke> | null>(
    null,
  );
  const previewOverridesRef = useRef<ReadonlyMap<string, Stroke> | null>(null);

  const shapeDraftRef = useRef<{
    readonly kind: ShapeKind;
    readonly start: Point;
    end: Point;
    shiftKey: boolean;
  } | null>(null);

  const marqueeDraftRef = useRef<{
    readonly start: Point;
    end: Point;
    readonly additive: boolean;
  } | null>(null);

  const selectMoveRef = useRef<{
    readonly startPage: Point;
    readonly baseline: readonly Stroke[];
    moved: boolean;
    latest: readonly Stroke[];
  } | null>(null);

  const holdToShape = useHoldToShape({
    getPoints: getStrokePoints,
    getStyle: getActiveStrokeStyle,
    getPageId: () => useCanvasStore.getState().activePageId,
    getScale: () => useCanvasStore.getState().viewport.scale,
    onSnapChange: onScheduleLiveRedraw,
  });

  const setPreviewTransforms = useCallback(
    (overrides: ReadonlyMap<string, Stroke> | null) => {
      previewOverridesRef.current = overrides;
      setPreviewOverrides(overrides);
      onRedrawCommitted();
    },
    [onRedrawCommitted],
  );

  const openTextEditorForStroke = useCallback(
    (stroke: Stroke) => {
      if (!stroke.textAnnotation) return;
      const ann = stroke.textAnnotation;
      clearSelectedStrokes();
      setEditingTextStrokeId(stroke.id);
      setTextDraft({
        strokeId: stroke.id,
        pageX: ann.x,
        pageY: ann.y,
        initialText: ann.text,
        fontSize: ann.fontSize,
        color: ann.color,
        align: ann.align ?? 'center',
      });
    },
    [clearSelectedStrokes, setEditingTextStrokeId],
  );

  const commitTextDraft = useCallback(
    (rawText: string, anchor: Point) => {
      const current = textDraftRef.current;
      setTextDraft(null);
      setEditingTextStrokeId(null);
      if (!current) return;

      const trimmed = rawText.trimEnd();
      if (current.strokeId) {
        if (!trimmed.trim()) {
          eraseStrokesByIds([current.strokeId]);
          return;
        }
        const existing = strokes.find((s) => s.id === current.strokeId);
        if (existing && existing.textAnnotation && existing.textAnnotation.text !== trimmed) {
          const updated = updateTextStrokeContent(existing, trimmed);
          updateStrokesBatch([updated], 'Edit text');
        }
        return;
      }

      if (!trimmed.trim()) {
        return;
      }

      const newStroke = createTextStroke({
        pageId: activePageId,
        text: trimmed,
        x: anchor.x,
        y: anchor.y,
        fontSize: current.fontSize,
        color: current.color,
        align: current.align,
      });
      commitStrokeObject(newStroke, 'Add text');
      setTool('select');
      setSelectedStrokeIds([newStroke.id]);
    },
    [
      activePageId,
      commitStrokeObject,
      eraseStrokesByIds,
      setEditingTextStrokeId,
      setSelectedStrokeIds,
      setTool,
      strokes,
      updateStrokesBatch,
    ],
  );

  const cancelTextDraft = useCallback(() => {
    setTextDraft(null);
    setEditingTextStrokeId(null);
  }, [setEditingTextStrokeId]);

  const blurActiveTextDraftIfOpen = useCallback((): boolean => {
    if (!textDraftRef.current) return false;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    return true;
  }, []);

  const getLiveOverlaySnapshot = useCallback((): LiveOverlaySnapshot => {
    const snapped = holdToShape.snappedStrokeRef.current;
    if (snapped?.shape) {
      return {
        liveShape: snapped.shape,
        liveShapeStyle: snapped.style,
        marqueeBox: null,
      };
    }

    const sh = shapeDraftRef.current;
    if (sh) {
      const liveShape: CanvasShapeData = isBoxShape(sh.kind)
        ? {
            kind: sh.kind,
            ...normalizeDragBox(sh.start, sh.end, sh.shiftKey),
          }
        : (() => {
            const endPt = snapLineEndpoint(sh.start, sh.end, sh.shiftKey);
            return {
              kind: sh.kind,
              x: sh.start.x,
              y: sh.start.y,
              width: endPt.x - sh.start.x,
              height: endPt.y - sh.start.y,
            };
          })();

      return {
        liveShape,
        liveShapeStyle: {
          tool: 'pen',
          color: penColor,
          size: shapeSize,
          opacity: PEN_HIGHLIGHTER_DEFAULT_OPACITY.pen,
        },
        marqueeBox: null,
      };
    }

    const mq = marqueeDraftRef.current;
    if (mq) {
      return {
        liveShape: null,
        liveShapeStyle: null,
        marqueeBox: {
          minX: Math.min(mq.start.x, mq.end.x),
          minY: Math.min(mq.start.y, mq.end.y),
          maxX: Math.max(mq.start.x, mq.end.x),
          maxY: Math.max(mq.start.y, mq.end.y),
        },
      };
    }

    return { liveShape: null, liveShapeStyle: null, marqueeBox: null };
  }, [holdToShape.snappedStrokeRef, penColor, shapeSize]);

  const handleObjectPointerDown = useCallback(
    (pagePt: Point, event: React.PointerEvent<HTMLDivElement>): 'handled' | 'text-opened' | false => {
      const store = useCanvasStore.getState();
      const tool = store.activeTool;

      if (tool === 'text') {
        event.preventDefault();
        const hit = hitTestSelectableObject(strokes, pagePt, 8 / Math.max(0.5, viewport.scale));
        if (hit?.textAnnotation) {
          openTextEditorForStroke(hit);
          return 'text-opened';
        }
        clearSelectedStrokes();
        setEditingTextStrokeId('new-draft');
        setTextDraft({
          strokeId: null,
          pageX: pagePt.x,
          pageY: pagePt.y,
          initialText: '',
          fontSize: Math.max(16, Math.min(36, Math.round(penSize * 4.5))),
          color: penColor,
          align: 'left',
        });
        return 'text-opened';
      }

      if (isShapeTool(tool)) {
        clearSelectedStrokes();
        shapeDraftRef.current = {
          kind: tool,
          start: pagePt,
          end: pagePt,
          shiftKey: event.shiftKey,
        };
        onScheduleLiveRedraw();
        return 'handled';
      }

      if (tool === 'select') {
        const tol = 9 / Math.max(0.5, viewport.scale);
        const hit = hitTestSelectableObject(strokes, pagePt, tol);
        if (hit) {
          setImageEditMode(false);
          let nextSelectedIds: string[];
          if (event.shiftKey) {
            const exists = store.selectedStrokeIds.includes(hit.id);
            nextSelectedIds = exists
              ? store.selectedStrokeIds.filter((id) => id !== hit.id)
              : [...store.selectedStrokeIds, hit.id];
          } else if (store.selectedStrokeIds.includes(hit.id)) {
            nextSelectedIds = [...store.selectedStrokeIds];
          } else {
            nextSelectedIds = [hit.id];
          }
          setSelectedStrokeIds(nextSelectedIds);

          const selectedSet = new Set(nextSelectedIds);
          const baseline = strokes.filter((s) => selectedSet.has(s.id));
          if (!event.shiftKey && baseline.length > 0) {
            selectMoveRef.current = {
              startPage: pagePt,
              baseline,
              moved: false,
              latest: baseline,
            };
          }
          return 'handled';
        }

        const hitImg = findHitReferenceImage(referenceImages, pagePt);
        if (hitImg) {
          clearSelectedStrokes();
          setSelectedImageId(hitImg.id);
          setImageEditMode(true);
          return 'handled';
        }

        setImageEditMode(false);
        if (!event.shiftKey) {
          clearSelectedStrokes();
        }
        marqueeDraftRef.current = {
          start: pagePt,
          end: pagePt,
          additive: event.shiftKey,
        };
        onScheduleLiveRedraw();
        return 'handled';
      }

      return false;
    },
    [
      clearSelectedStrokes,
      onScheduleLiveRedraw,
      openTextEditorForStroke,
      penColor,
      penSize,
      referenceImages,
      setEditingTextStrokeId,
      setImageEditMode,
      setSelectedImageId,
      setSelectedStrokeIds,
      strokes,
      viewport.scale,
    ],
  );

  const handleObjectPointerMove = useCallback(
    (pagePt: Point, event: React.PointerEvent<HTMLDivElement>): boolean => {
      if (shapeDraftRef.current) {
        shapeDraftRef.current.end = pagePt;
        shapeDraftRef.current.shiftKey = event.shiftKey;
        onScheduleLiveRedraw();
        return true;
      }

      if (selectMoveRef.current) {
        const move = selectMoveRef.current;
        const dx = pagePt.x - move.startPage.x;
        const dy = pagePt.y - move.startPage.y;
        if (move.moved || Math.hypot(dx, dy) >= 2 / Math.max(0.5, viewport.scale)) {
          move.moved = true;
          const updated = move.baseline.map((s) => translateStrokeObject(s, dx, dy));
          move.latest = updated;
          const map = new Map<string, Stroke>();
          for (const s of updated) {
            map.set(s.id, s);
          }
          setPreviewTransforms(map);
        }
        return true;
      }

      if (marqueeDraftRef.current) {
        marqueeDraftRef.current.end = pagePt;
        onScheduleLiveRedraw();
        return true;
      }

      return false;
    },
    [onScheduleLiveRedraw, setPreviewTransforms, viewport.scale],
  );

  const handleObjectPointerUp = useCallback(
    (pagePt: Point, cancelled: boolean, event: React.PointerEvent<HTMLDivElement>): boolean => {
      if (shapeDraftRef.current) {
        const sh = shapeDraftRef.current;
        shapeDraftRef.current = null;
        if (!cancelled) {
          const dist = Math.hypot(pagePt.x - sh.start.x, pagePt.y - sh.start.y);
          if (dist >= 6) {
            const shapeStroke = createShapeStroke({
              pageId: activePageId,
              kind: sh.kind,
              start: sh.start,
              end: pagePt,
              color: penColor,
              strokeWidth: shapeSize,
              shiftKey: event.shiftKey,
            });
            commitStrokeObject(shapeStroke, 'Draw shape');
          }
        }
        return true;
      }

      if (selectMoveRef.current) {
        const move = selectMoveRef.current;
        selectMoveRef.current = null;
        setPreviewTransforms(null);
        if (!cancelled && move.moved) {
          updateStrokesBatch(move.latest, 'Move objects');
        }
        return true;
      }

      if (marqueeDraftRef.current) {
        const mq = marqueeDraftRef.current;
        marqueeDraftRef.current = null;
        if (!cancelled) {
          const dist = Math.hypot(pagePt.x - mq.start.x, pagePt.y - mq.start.y);
          if (dist >= 6) {
            const marqueeBox: BoundingBox = {
              minX: Math.min(mq.start.x, pagePt.x),
              minY: Math.min(mq.start.y, pagePt.y),
              maxX: Math.max(mq.start.x, pagePt.x),
              maxY: Math.max(mq.start.y, pagePt.y),
            };
            const hits = findObjectsInMarquee(strokes, marqueeBox).map((s) => s.id);
            if (mq.additive) {
              const prev = useCanvasStore.getState().selectedStrokeIds;
              setSelectedStrokeIds([...new Set([...prev, ...hits])]);
            } else {
              setSelectedStrokeIds(hits);
            }
          }
        }
        return true;
      }

      return false;
    },
    [
      activePageId,
      commitStrokeObject,
      penColor,
      setPreviewTransforms,
      setSelectedStrokeIds,
      shapeSize,
      strokes,
      updateStrokesBatch,
    ],
  );

  const handleCanvasDoubleClick = useCallback(
    (pagePt: Point) => {
      const store = useCanvasStore.getState();
      if (store.isFocusMode || store.activeTool === 'eraser') return;
      const hit = hitTestSelectableObject(strokes, pagePt, 10 / Math.max(0.5, viewport.scale));
      if (hit?.textAnnotation) {
        openTextEditorForStroke(hit);
        return;
      }
      const hitImg = findHitReferenceImage(referenceImages, pagePt);
      if (hitImg) {
        clearSelectedStrokes();
        setSelectedImageId(hitImg.id);
        setImageEditMode(true);
      }
    },
    [
      clearSelectedStrokes,
      openTextEditorForStroke,
      referenceImages,
      setImageEditMode,
      setSelectedImageId,
      strokes,
      viewport.scale,
    ],
  );

  const resetObjectGestures = useCallback(() => {
    shapeDraftRef.current = null;
    marqueeDraftRef.current = null;
    selectMoveRef.current = null;
    previewOverridesRef.current = null;
    setPreviewOverrides(null);
    holdToShape.reset();
  }, [holdToShape]);

  const effectiveStrokes = useMemo(() => {
    if (!previewOverrides || previewOverrides.size === 0) {
      return strokes;
    }
    return strokes.map((s) => previewOverrides.get(s.id) ?? s);
  }, [previewOverrides, strokes]);

  return {
    textDraft,
    previewOverridesRef,
    effectiveStrokes,
    holdToShape,
    setPreviewTransforms,
    openTextEditorForStroke,
    commitTextDraft,
    cancelTextDraft,
    blurActiveTextDraftIfOpen,
    getLiveOverlaySnapshot,
    handleObjectPointerDown,
    handleObjectPointerMove,
    handleObjectPointerUp,
    handleCanvasDoubleClick,
    resetObjectGestures,
  };
}
