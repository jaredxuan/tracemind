import { useCallback, useMemo, useRef } from 'react';
import {
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
  StrokeInputProcessor,
  screenToPage,
  type StrokeStyle,
} from '../core/canvas/index.ts';
import { useCanvasKeyboard } from '../hooks/useCanvasKeyboard.ts';
import { useCanvasLayers } from '../hooks/useCanvasLayers.ts';
import { useCanvasObjectInteractions } from '../hooks/useCanvasObjectInteractions.ts';
import { useCanvasPointerDrawing } from '../hooks/useCanvasPointerDrawing.ts';
import { useCanvasWheelZoom } from '../hooks/useCanvasWheelZoom.ts';
import { usePageImageImport } from '../hooks/usePageImageImport.ts';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { CanvasCursorOverlay } from './CanvasCursorOverlay.tsx';
import { CanvasSelectionOverlay } from './CanvasSelectionOverlay.tsx';
import { CanvasTextEditor } from './CanvasTextEditor.tsx';
import { InkFocusOverlay } from './InkFocusOverlay.tsx';
import { PageImageOverlay } from './PageImageOverlay.tsx';

/**
 * Interactive multi-layer HTMLCanvas drafting surface coordinating pointer drawing,
 * object transforms, focus lasso, screenshot overlays, and hardware-accelerated brush cursor.
 */
export function CanvasViewport() {
  const theme = useCanvasStore((s) => s.theme);
  const activeTool = useCanvasStore((s) => s.activeTool);
  const penColor = useCanvasStore((s) => s.penColor);
  const highlighterColor = useCanvasStore((s) => s.highlighterColor);
  const toolSizes = useCanvasStore((s) => s.toolSizes);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const strokes = useCanvasStore((s) => s.strokes);
  const showReferenceGrid = useCanvasStore((s) => s.showReferenceGrid);
  const pressureSensitivity = useCanvasStore((s) => s.pressureSensitivity);
  const strokeSmoothing = useCanvasStore((s) => s.strokeSmoothing);
  const viewport = useCanvasStore((s) => s.viewport);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const isFocusMode = useCanvasStore((s) => s.isFocusMode);
  const focusSelection = useCanvasStore((s) => s.focusSelection);
  const selectedStrokeIds = useCanvasStore((s) => s.selectedStrokeIds);
  const selectedImageId = useCanvasStore((s) => s.selectedImageId);
  const isImageEditMode = useCanvasStore((s) => s.isImageEditMode);

  const commitStroke = useCanvasStore((s) => s.commitStroke);
  const commitStrokeObject = useCanvasStore((s) => s.commitStrokeObject);
  const updateStrokesBatch = useCanvasStore((s) => s.updateStrokesBatch);
  const duplicateStrokesByIds = useCanvasStore((s) => s.duplicateStrokesByIds);
  const eraseStrokesByIds = useCanvasStore((s) => s.eraseStrokesByIds);
  const clearSelectedStrokes = useCanvasStore((s) => s.clearSelectedStrokes);
  const setViewportSize = useCanvasStore((s) => s.setViewportSize);
  const panByDelta = useCanvasStore((s) => s.panByDelta);
  const setFocusMode = useCanvasStore((s) => s.setFocusMode);
  const setFocusSelection = useCanvasStore((s) => s.setFocusSelection);
  const clearFocusSelection = useCanvasStore((s) => s.clearFocusSelection);
  const setImageEditMode = useCanvasStore((s) => s.setImageEditMode);
  const importPageImage = useCanvasStore((s) => s.importPageImage);
  const updatePageImage = useCanvasStore((s) => s.updatePageImage);
  const fitPageImage = useCanvasStore((s) => s.fitPageImage);
  const removePageImage = useCanvasStore((s) => s.removePageImage);
  const runScan = useAiTraceStore((s) => s.runScan);

  const activePage = useMemo(
    () => pages.find((page) => page.id === activePageId),
    [pages, activePageId],
  );
  const paperBackground = activePage?.background ?? 'dots';
  const referenceImages = activePage?.referenceImages;
  const { pageWidth, pageHeight } = useMemo(
    () => resolveActivePageSize(pages, activePageId, viewportSize),
    [pages, activePageId, viewportSize],
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const committedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorElRef = useRef<HTMLDivElement | null>(null);

  const processorRef = useRef<StrokeInputProcessor>(new StrokeInputProcessor());
  const erasedInGestureRef = useRef<Set<string>>(new Set());
  const isFocusDragRef = useRef(false);

  const bgRedrawProxyRef = useRef<() => void>(() => undefined);
  const committedRedrawProxyRef = useRef<() => void>(() => undefined);
  const liveScheduleProxyRef = useRef<() => void>(() => undefined);

  const activeStrokeStyle = useMemo<StrokeStyle>(() => {
    const tool = activeTool === 'highlighter' ? 'highlighter' : 'pen';
    return {
      tool,
      color: tool === 'highlighter' ? highlighterColor : penColor,
      size: toolSizes[tool],
      opacity: PEN_HIGHLIGHTER_DEFAULT_OPACITY[tool],
    };
  }, [activeTool, highlighterColor, penColor, toolSizes]);

  const activeStrokeStyleRef = useRef(activeStrokeStyle);
  activeStrokeStyleRef.current = activeStrokeStyle;

  const {
    decodedCacheRef,
    isDragOverImage,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  } = usePageImageImport({
    referenceImages,
    importPageImage,
    onImagesReady: useCallback(() => bgRedrawProxyRef.current(), []),
  });

  const {
    isSpacePressed,
    isSpacePressedRef,
    qHotkeyRef,
    restoreFocusAfterDragRef,
  } = useCanvasKeyboard({ isFocusDragRef });

  const objectInteractions = useCanvasObjectInteractions({
    activePageId,
    strokes,
    referenceImages,
    penColor,
    penSize: toolSizes.pen,
    shapeSize: toolSizes.shape ?? toolSizes.pen,
    viewport,
    getStrokePoints: useCallback(() => processorRef.current.getPoints(), []),
    getActiveStrokeStyle: useCallback(() => activeStrokeStyleRef.current, []),
    onScheduleLiveRedraw: useCallback(() => liveScheduleProxyRef.current(), []),
    onRedrawCommitted: useCallback(() => committedRedrawProxyRef.current(), []),
  });

  const layers = useCanvasLayers({
    containerRef,
    bgCanvasRef,
    committedCanvasRef,
    liveCanvasRef,
    viewport,
    pageWidth,
    pageHeight,
    theme,
    paperBackground,
    referenceImages,
    decodedCacheRef,
    showReferenceGrid,
    strokes,
    activeStrokeStyle,
    editingTextId: objectInteractions.textDraft?.strokeId ?? null,
    erasedInGestureRef,
    previewOverridesRef: objectInteractions.previewOverridesRef,
    getStrokePoints: useCallback(() => processorRef.current.getPoints(), []),
    getLiveOverlaySnapshot: objectInteractions.getLiveOverlaySnapshot,
    setViewportSize,
  });

  bgRedrawProxyRef.current = () => layers.redrawBackgroundRef.current();
  committedRedrawProxyRef.current = () => layers.redrawCommittedRef.current();
  liveScheduleProxyRef.current = () => layers.scheduleLiveRedrawRef.current();

  useCanvasWheelZoom(containerRef);

  const pointer = useCanvasPointerDrawing({
    containerRef,
    cursorElRef,
    pageSizeRef: layers.pageSizeRef,
    erasedInGestureRef,
    isFocusDragRef,
    isSpacePressedRef,
    qHotkeyRef,
    restoreFocusAfterDragRef,
    activeTool,
    toolSizes,
    viewportScale: viewport.scale,
    pressureSensitivity,
    strokeSmoothing,
    activePageId,
    pageWidth,
    pageHeight,
    theme,
    strokes,
    referenceImages,
    processorRef,
    objectInteractions,
    redrawCommitted: layers.redrawCommitted,
    clearLiveLayer: layers.clearLiveLayer,
    scheduleLiveRedraw: layers.scheduleLiveRedraw,
    panByDelta,
    commitStroke,
    commitStrokeObject,
    eraseStrokesByIds,
    setFocusMode,
    setFocusSelection,
    clearFocusSelection,
    runScan,
  });

  const selectedStrokes = useMemo(() => {
    if (selectedStrokeIds.length === 0) return [];
    const idSet = new Set(selectedStrokeIds);
    return objectInteractions.effectiveStrokes.filter((s) => idSet.has(s.id));
  }, [objectInteractions.effectiveStrokes, selectedStrokeIds]);

  const editableImage =
    isImageEditMode && referenceImages && referenceImages.length > 0
      ? (referenceImages.find((img) => img.id === selectedImageId) ??
        referenceImages[referenceImages.length - 1] ??
        null)
      : null;

  const containerCursorClass = pointer.isPanning
    ? 'cursor-grabbing'
    : isSpacePressed
      ? 'cursor-grab'
      : isFocusMode
        ? 'cursor-crosshair'
        : activeTool === 'select'
          ? 'cursor-default'
          : activeTool === 'text'
            ? 'cursor-text'
            : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      data-testid="canvas-viewport"
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault();
        }
      }}
      onDoubleClick={(e) => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const pagePt = screenToPage(
          e.clientX - rect.left,
          e.clientY - rect.top,
          useCanvasStore.getState().viewport,
        );
        objectInteractions.handleCanvasDoubleClick(pagePt);
      }}
      onPointerDown={pointer.handlePointerDown}
      onPointerMove={pointer.handlePointerMove}
      onPointerUp={(e) => pointer.finishActivePointer(e, false)}
      onPointerCancel={(e) => pointer.finishActivePointer(e, true)}
      onPointerLeave={pointer.handlePointerLeave}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative w-full h-full touch-none select-none overflow-hidden ${containerCursorClass}`}
    >
      {/* Layer 1: Paper Background + Imported Reference Images */}
      <canvas
        ref={bgCanvasRef}
        data-testid="canvas-background-layer"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Layer 2: Committed Strokes */}
      <canvas
        ref={committedCanvasRef}
        data-testid="canvas-committed-layer"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Layer 3: Active Live Stroke Overlay */}
      <canvas
        ref={liveCanvasRef}
        data-testid="canvas-live-layer"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Layer 3.5: Transient Ink-as-Prompt Glowing Focus Lasso + Floating Action Pill */}
      <InkFocusOverlay
        focusDraftPoints={pointer.focusDraftPoints}
        focusSelection={focusSelection}
        viewport={viewport}
        viewportSize={viewportSize}
        pageWidth={pageWidth}
        pageHeight={pageHeight}
        onSelectAction={(mode) => pointer.handleFocusAction(focusSelection, mode)}
        onCancelSelection={clearFocusSelection}
      />

      {/* Interactive Selection Transform Box + Contextual Actions */}
      {!isFocusMode && activeTool === 'select' && !pointer.isPanning && !objectInteractions.textDraft && (
        <CanvasSelectionOverlay
          selectedStrokes={selectedStrokes}
          viewport={viewport}
          theme={theme}
          onPreviewTransforms={objectInteractions.setPreviewTransforms}
          onCommitTransforms={(updated, label) => updateStrokesBatch(updated, label)}
          onDuplicateSelected={() => duplicateStrokesByIds(selectedStrokeIds)}
          onDeleteSelected={() => {
            const ids = [...selectedStrokeIds];
            clearSelectedStrokes();
            eraseStrokesByIds(ids);
          }}
          onEditTextStroke={(stroke) => objectInteractions.openTextEditorForStroke(stroke)}
        />
      )}

      {/* Zero-Chrome Inline Canvas Text Input */}
      {objectInteractions.textDraft && (
        <CanvasTextEditor
          draft={objectInteractions.textDraft}
          viewport={viewport}
          theme={theme}
          onCommit={objectInteractions.commitTextDraft}
          onCancel={objectInteractions.cancelTextDraft}
        />
      )}

      {/* Interactive Reposition & Resize Frame when Adjusting Imported Screenshot */}
      {editableImage && (
        <PageImageOverlay
          image={editableImage}
          viewport={viewport}
          onUpdateTransform={(patch, persist) =>
            updatePageImage(editableImage.id, patch, activePageId, persist)
          }
          onFit={() => fitPageImage(editableImage.id, 0.86, activePageId)}
          onRemove={() => removePageImage(editableImage.id, activePageId)}
          onDone={() => setImageEditMode(false)}
        />
      )}

      {/* Drag-and-Drop Dropzone + Zero-Render Ref-Based Brush Cursor */}
      <CanvasCursorOverlay
        isDragOverImage={isDragOverImage}
        cursorElRef={cursorElRef}
        isSpacePressed={isSpacePressed}
        isPanning={pointer.isPanning}
        isFocusMode={isFocusMode}
        activeTool={activeTool}
        activeColor={activeStrokeStyle.color}
        toolSizes={toolSizes}
        viewportScale={viewport.scale}
        theme={theme}
      />
    </div>
  );
}
