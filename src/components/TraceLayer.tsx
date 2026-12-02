import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  ANALYSIS_MODE_META,
  clampTraceLabelCoordinates,
  resolveScanAnchors,
} from '../core/ai/index.ts';
import { resolveStrokeDisplayColor } from '../core/canvas/index.ts';
import { selectTraceForTier } from '../core/evaluation/index.ts';
import { resolveActivePageSize } from '../store/canvasStoreHelpers.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { TraceAnchorPinsOverlay } from './TraceAnchorPinsOverlay.tsx';
import { TraceMagnifierLoupe } from './TraceMagnifierLoupe.tsx';

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function measureSvgPathLength(pathEl: SVGPathElement | null): number {
  if (!pathEl) return 200;
  try {
    const length = pathEl.getTotalLength();
    return Number.isFinite(length) && length > 0 ? length : 200;
  } catch {
    return 200;
  }
}

/**
 * Computes Micro-Drill 0.5x slow-motion sweep duration scaled relative to `tracePlaybackSpeed`.
 */
export function computeMicroDrillSweepDurationMs(
  pathLengthPx: number,
  playbackSpeed: number,
): number {
  const safeSpeed = playbackSpeed > 0 && Number.isFinite(playbackSpeed) ? playbackSpeed : 1;
  const normalStepMs = Math.max(250, Math.min(2500, Math.max(1, pathLengthPx) * 2.8)) / safeSpeed;
  return Math.round(normalStepMs / 0.5);
}

export function TraceLayer() {
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const strokes = useCanvasStore((s) => s.strokes);
  const theme = useCanvasStore((s) => s.theme);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const viewport = useCanvasStore((s) => s.viewport);
  const { pageWidth, pageHeight } = resolveActivePageSize(pages, activePageId, viewportSize);
  const activePage = pages.find((p) => p.id === activePageId);
  const referenceImages = activePage?.referenceImages;
  const paperBackground = activePage?.background ?? 'dots';

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const traceVisible = useAiTraceStore((s) => s.traceVisible);
  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);
  const tracePlaybackSpeed = useAiTraceStore((s) => s.tracePlaybackSpeed);
  const isPlaying = useAiTraceStore((s) => s.isPlaying);
  const currentStepIndex = useAiTraceStore((s) => s.currentStepIndex);
  const playbackRevision = useAiTraceStore((s) => s.playbackRevision);
  const hoveredStepIndex = useAiTraceStore((s) => s.hoveredStepIndex);
  const pinnedStepIndex = useAiTraceStore((s) => s.pinnedStepIndex);
  const vectorOverlayVisible = useAiTraceStore((s) => s.vectorOverlayVisible);
  const magnifierEnabled = useAiTraceStore((s) => s.magnifierEnabled);
  const practiceModeEnabled = useAiTraceStore((s) => s.practiceModeEnabled);
  const highlightDeviations = useAiTraceStore((s) => s.highlightDeviations);
  const evaluationResult = useAiTraceStore((s) => s.evaluationResult);
  const adaptiveState = useAiTraceStore((s) => s.adaptiveState);

  const advanceStep = useAiTraceStore((s) => s.advanceStep);
  const setHoveredStepIndex = useAiTraceStore((s) => s.setHoveredStepIndex);
  const setPinnedStepIndex = useAiTraceStore((s) => s.setPinnedStepIndex);
  const jumpToStep = useAiTraceStore((s) => s.jumpToStep);
  const setAnchorOffset = useAiTraceStore((s) => s.setAnchorOffset);
  const setVectorLayerOffset = useAiTraceStore((s) => s.setVectorLayerOffset);

  const session = sessionsByPage[activePageId];
  const allAnchors = useMemo(() => {
    if (!session) return [];
    const defaultCol = ANALYSIS_MODE_META[session.result.mode].defaultStrokeColor;
    return resolveScanAnchors(session.result, defaultCol);
  }, [session]);

  const displaySlice = useMemo(() => {
    if (!session) return null;
    return selectTraceForTier(
      session.result.tracePaths,
      session.result.traceLabels,
      adaptiveState.unlockedTier,
      adaptiveState.guidanceMode,
      allAnchors,
    );
  }, [session, adaptiveState.unlockedTier, adaptiveState.guidanceMode, allAnchors]);

  const traceAnchors = useMemo(() => displaySlice?.visibleAnchors ?? [], [displaySlice]);
  const tracePaths = useMemo(() => displaySlice?.visiblePaths ?? [], [displaySlice]);
  const traceLabels = useMemo(() => displaySlice?.visibleLabels ?? [], [displaySlice]);
  const totalSteps = displaySlice?.visibleStepCount ?? 0;

  const anchorOffsets = session?.anchorOffsets;
  const vectorOffset = session?.vectorLayerOffset ?? { dx: 0, dy: 0 };

  const pathRefs = useRef<Array<SVGPathElement | null>>([]);
  const pathLengthsRef = useRef<number[]>([]);
  const vectorGroupRef = useRef<SVGGElement | null>(null);
  const tipDotRef = useRef<SVGCircleElement | null>(null);
  const microDrillPathRef = useRef<SVGPathElement | null>(null);
  const microDrillTipRef = useRef<SVGCircleElement | null>(null);
  const pausedProgressRef = useRef<number>(0);
  const lastRevisionRef = useRef<number>(playbackRevision);
  const lastStepRef = useRef<number>(currentStepIndex);
  const lastPageIdRef = useRef<string>(activePageId);

  const vectorDragRef = useRef<{
    readonly pointerId: number;
    readonly startClientX: number;
    readonly startClientY: number;
    readonly baseDx: number;
    readonly baseDy: number;
    currentDx: number;
    currentDy: number;
    moved: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    if (!session) {
      pathLengthsRef.current = [];
      return;
    }
    pathLengthsRef.current = tracePaths.map((_, idx) =>
      measureSvgPathLength(pathRefs.current[idx] ?? null),
    );
  }, [session, tracePaths]);

  useEffect(() => {
    if (
      lastPageIdRef.current !== activePageId ||
      lastRevisionRef.current !== playbackRevision ||
      lastStepRef.current !== currentStepIndex
    ) {
      pausedProgressRef.current = 0;
      lastPageIdRef.current = activePageId;
      lastRevisionRef.current = playbackRevision;
      lastStepRef.current = currentStepIndex;
    }

    if (!session || !traceVisible || !vectorOverlayVisible || totalSteps === 0) {
      return;
    }

    const pathCount = tracePaths.length;
    const lengths =
      pathLengthsRef.current.length === pathCount
        ? pathLengthsRef.current
        : tracePaths.map((_, idx) => measureSvgPathLength(pathRefs.current[idx] ?? null));
    pathLengthsRef.current = lengths;

    const applyStaticOffsets = (activePartialProgress: number) => {
      for (let i = 0; i < pathCount; i += 1) {
        const el = pathRefs.current[i];
        const len = lengths[i] ?? 200;
        if (!el) continue;

        el.style.strokeDasharray = `${len}`;
        if (i < currentStepIndex) {
          el.style.strokeDashoffset = '0';
        } else if (i === currentStepIndex) {
          const eased = easeInOutCubic(activePartialProgress);
          el.style.strokeDashoffset = `${len * (1 - eased)}`;
        } else {
          el.style.strokeDashoffset = `${len}`;
        }
      }
    };

    const hideTip = () => {
      if (tipDotRef.current) {
        tipDotRef.current.style.opacity = '0';
      }
    };

    if (!isPlaying || currentStepIndex >= totalSteps) {
      // Preserve partial stroke progress if paused mid-animation; when jumping steps while paused, show the active step in full.
      const staticProgress = pausedProgressRef.current > 0 ? pausedProgressRef.current : 1;
      applyStaticOffsets(staticProgress);
      hideTip();
      return;
    }

    applyStaticOffsets(pausedProgressRef.current);

    const activeEl =
      currentStepIndex < pathCount ? pathRefs.current[currentStepIndex] : null;
    const activeLen = lengths[currentStepIndex] ?? 200;

    if (!activeEl) {
      hideTip();
      const labelDelayMs = Math.round(450 / tracePlaybackSpeed);
      const labelOnlyTimer = window.setTimeout(() => {
        advanceStep(totalSteps);
      }, labelDelayMs);
      return () => window.clearTimeout(labelOnlyTimer);
    }

    const durationMs = Math.max(250, Math.min(2500, activeLen * 2.8)) / tracePlaybackSpeed;
    const startProgress = pausedProgressRef.current;
    let startTimestamp: number | null = null;
    let rafId: number | null = null;
    let beatTimer: number | null = null;
    let cancelled = false;

    const stepFrame = (timestamp: number) => {
      if (cancelled) return;
      if (startTimestamp === null) {
        startTimestamp = timestamp;
      }

      const elapsed = timestamp - startTimestamp;
      const progress = Math.min(1, startProgress + elapsed / durationMs);
      pausedProgressRef.current = progress;

      const eased = easeInOutCubic(progress);
      activeEl.style.strokeDasharray = `${activeLen}`;
      activeEl.style.strokeDashoffset = `${activeLen * (1 - eased)}`;

      if (tipDotRef.current) {
        try {
          const pt = activeEl.getPointAtLength(activeLen * eased);
          tipDotRef.current.setAttribute('cx', String(pt.x));
          tipDotRef.current.setAttribute('cy', String(pt.y));
          tipDotRef.current.style.opacity = '1';
        } catch {
          tipDotRef.current.style.opacity = '0';
        }
      }

      if (progress < 1) {
        rafId = window.requestAnimationFrame(stepFrame);
      } else {
        pausedProgressRef.current = 0;
        hideTip();
        beatTimer = window.setTimeout(() => {
          if (!cancelled) {
            advanceStep(totalSteps);
          }
        }, 120);
      }
    };

    rafId = window.requestAnimationFrame(stepFrame);

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (beatTimer !== null) {
        window.clearTimeout(beatTimer);
      }
    };
  }, [
    activePageId,
    advanceStep,
    currentStepIndex,
    isPlaying,
    playbackRevision,
    session,
    totalSteps,
    tracePaths,
    tracePlaybackSpeed,
    traceVisible,
    vectorOverlayVisible,
  ]);

  const deviatedSegments = evaluationResult?.deviatedSegments ?? [];
  const showDeviations =
    practiceModeEnabled && highlightDeviations && deviatedSegments.length > 0;
  const microDrillPathD = adaptiveState.microDrillPathD;
  const showMicroDrill = Boolean(
    practiceModeEnabled && adaptiveState.microDrillActive && microDrillPathD,
  );

  useEffect(() => {
    const drillEl = microDrillPathRef.current;
    const tipEl = microDrillTipRef.current;
    if (!showMicroDrill || !drillEl) {
      if (tipEl) tipEl.style.opacity = '0';
      return;
    }

    const totalLen = measureSvgPathLength(drillEl);
    const sweepDurationMs = computeMicroDrillSweepDurationMs(totalLen, tracePlaybackSpeed);
    const cyclePauseMs = 380;
    const totalCycleMs = sweepDurationMs + cyclePauseMs;
    let startTs: number | null = null;
    let rafId: number | null = null;
    let cancelled = false;

    const frame = (ts: number) => {
      if (cancelled) return;
      if (startTs === null) startTs = ts;
      const elapsed = (ts - startTs) % totalCycleMs;
      const rawProgress = Math.min(1, elapsed / sweepDurationMs);
      const eased = easeInOutCubic(rawProgress);

      drillEl.style.strokeDasharray = `${totalLen}`;
      drillEl.style.strokeDashoffset = `${totalLen * (1 - eased)}`;

      if (tipEl) {
        try {
          const pt = drillEl.getPointAtLength(totalLen * eased);
          tipEl.setAttribute('cx', String(pt.x));
          tipEl.setAttribute('cy', String(pt.y));
          tipEl.style.opacity = elapsed <= sweepDurationMs ? '1' : '0.4';
        } catch {
          tipEl.style.opacity = '0';
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [showMicroDrill, microDrillPathD, tracePlaybackSpeed]);

  if (!session || totalSteps === 0 || (!traceVisible && !showDeviations && !showMicroDrill)) {
    return null;
  }

  const mode = session.result.mode;
  const defaultStrokeColor =
    mode === 'art-redline'
      ? theme === 'dark'
        ? '#fb7185'
        : '#e11d48'
      : mode === 'qa-annotate'
        ? theme === 'dark'
          ? '#34d399'
          : ANALYSIS_MODE_META['qa-annotate'].defaultStrokeColor
        : theme === 'dark'
          ? '#22d3ee'
          : ANALYSIS_MODE_META['stem-solver'].defaultStrokeColor;

  const haloStrokeColor = theme === 'dark' ? '#1e2126' : '#f9f5ec';
  const svgWidth = Math.max(1, viewportSize.width);
  const svgHeight = Math.max(1, viewportSize.height);
  const activeStepHighlight = hoveredStepIndex ?? pinnedStepIndex;
  const activeFocusAnchor =
    activeStepHighlight !== null
      ? traceAnchors.find((a) => a.stepIndex === activeStepHighlight) ?? null
      : null;

  return (
    <>
      <div
        data-testid="trace-layer"
        className="pointer-events-none fixed inset-0 w-full h-full z-10 overflow-hidden"
      >
        {/* Draggable Precision Vector Layer & Evaluation Paths */}
        <svg
          data-testid="trace-layer-svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-full pointer-events-none"
        >
          <defs>
            <clipPath id="tracemind-trace-page-clip">
              <rect x={0} y={0} width={pageWidth} height={pageHeight} />
            </clipPath>
          </defs>
          <g
            data-testid="trace-layer-viewport-transform"
            transform={`translate(${viewport.offsetX} ${viewport.offsetY}) scale(${viewport.scale})`}
          >
            <g clipPath="url(#tracemind-trace-page-clip)">
              {traceVisible && vectorOverlayVisible && (
                <g
                  ref={vectorGroupRef}
                  data-testid="trace-vector-layer"
                  transform={`translate(${vectorOffset.dx} ${vectorOffset.dy})`}
                  style={{ opacity: traceOpacity / 100 }}
                  className="transition-opacity duration-150"
                >
                  {tracePaths.map((step, index) => {
                    const isStepHighlighted = activeStepHighlight === index;
                    const isDimmed = activeStepHighlight !== null && !isStepHighlighted;
                    const isPending = index > currentStepIndex;
                    const color = step.color
                      ? resolveStrokeDisplayColor(step.color, theme)
                      : defaultStrokeColor;

                    return (
                      <g key={step.id}>
                        <path
                          ref={(el) => {
                            pathRefs.current[index] = el;
                          }}
                          data-testid={`trace-path-${index}`}
                          d={step.d}
                          fill="none"
                          stroke={color}
                          strokeWidth={isStepHighlighted ? 3.8 : 2.4}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          style={{
                            opacity: isPending ? 0 : isDimmed ? 0.25 : 0.9,
                            filter: isStepHighlighted ? `drop-shadow(0 0 5px ${color})` : undefined,
                            transition: 'opacity 160ms ease, stroke-width 160ms ease',
                          }}
                        />
                        {/* Transparent wide grab rail for manual alignment dragging */}
                        {!isPending && (
                          <path
                            data-testid={`trace-vector-drag-${index}`}
                            d={step.d}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={18}
                            strokeLinecap="round"
                            className="pointer-events-auto cursor-grab active:cursor-grabbing"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              vectorDragRef.current = {
                                pointerId: e.pointerId,
                                startClientX: e.clientX,
                                startClientY: e.clientY,
                                baseDx: vectorOffset.dx,
                                baseDy: vectorOffset.dy,
                                currentDx: vectorOffset.dx,
                                currentDy: vectorOffset.dy,
                                moved: false,
                              };
                              try {
                                e.currentTarget.setPointerCapture(e.pointerId);
                              } catch {
                                // Ignore
                              }
                            }}
                            onPointerMove={(e) => {
                              const drag = vectorDragRef.current;
                              if (!drag || drag.pointerId !== e.pointerId) return;
                              e.stopPropagation();
                              const dist = Math.hypot(
                                e.clientX - drag.startClientX,
                                e.clientY - drag.startClientY,
                              );
                              if (drag.moved || dist >= 2) {
                                drag.moved = true;
                                const dx =
                                  drag.baseDx +
                                  (e.clientX - drag.startClientX) / Math.max(0.1, viewport.scale);
                                const dy =
                                  drag.baseDy +
                                  (e.clientY - drag.startClientY) / Math.max(0.1, viewport.scale);
                                drag.currentDx = dx;
                                drag.currentDy = dy;
                                vectorGroupRef.current?.setAttribute(
                                  'transform',
                                  `translate(${dx} ${dy})`,
                                );
                              }
                            }}
                            onPointerUp={(e) => {
                              const drag = vectorDragRef.current;
                              if (!drag || drag.pointerId !== e.pointerId) return;
                              vectorDragRef.current = null;
                              e.stopPropagation();
                              try {
                                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                                  e.currentTarget.releasePointerCapture(e.pointerId);
                                }
                              } catch {
                                // Ignore
                              }
                              if (drag.moved) {
                                setVectorLayerOffset(drag.currentDx, drag.currentDy);
                              }
                            }}
                            onPointerCancel={(e) => {
                              if (vectorDragRef.current?.pointerId === e.pointerId) {
                                vectorDragRef.current = null;
                                vectorGroupRef.current?.setAttribute(
                                  'transform',
                                  `translate(${vectorOffset.dx} ${vectorOffset.dy})`,
                                );
                              }
                            }}
                          />
                        )}
                      </g>
                    );
                  })}

                  {traceLabels.map((label, index) => {
                    const isRevealed = label.stepIndex <= currentStepIndex;
                    const isDimmed =
                      activeStepHighlight !== null && activeStepHighlight !== label.stepIndex;
                    const resolvedColor = resolveStrokeDisplayColor(label.color, theme);
                    const clamped = clampTraceLabelCoordinates(
                      label.x,
                      label.y,
                      pageWidth,
                      pageHeight,
                    );

                    return (
                      <text
                        key={label.id}
                        data-testid={`trace-label-${index}`}
                        x={clamped.x}
                        y={clamped.y}
                        fill={resolvedColor}
                        stroke={haloStrokeColor}
                        strokeWidth={Math.max(3, Math.round(label.fontSize * 0.22))}
                        strokeLinejoin="round"
                        fontSize={label.fontSize}
                        fontWeight={600}
                        textAnchor="middle"
                        dominantBaseline="central"
                        style={{
                          fontFamily: '"Inter", "PingFang SC", system-ui, sans-serif',
                          paintOrder: 'stroke',
                          opacity: !isRevealed ? 0 : isDimmed ? 0.3 : 1,
                          transition: 'opacity 200ms ease',
                        }}
                      >
                        {label.text}
                      </text>
                    );
                  })}

                  <circle
                    ref={tipDotRef}
                    r={5}
                    fill={defaultStrokeColor}
                    stroke={haloStrokeColor}
                    strokeWidth={2}
                    style={{ opacity: 0 }}
                  />
                </g>
              )}

              {showDeviations && (
                <g data-testid="deviation-highlight-group">
                  {deviatedSegments.map((seg) => (
                    <g key={seg.id}>
                      <path
                        d={seg.pathD}
                        fill="none"
                        stroke="#f59e0b"
                        strokeOpacity={0.35}
                        strokeWidth={12}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        data-testid={`deviation-segment-${seg.id}`}
                        d={seg.pathD}
                        fill="none"
                        stroke="#ef4444"
                        strokeDasharray="10 6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="tracemind-deviation-blink"
                      />
                    </g>
                  ))}
                </g>
              )}

              {showMicroDrill && microDrillPathD && (
                <g data-testid="micro-drill-overlay">
                  <path
                    d={microDrillPathD}
                    fill="none"
                    stroke="#0ea5e9"
                    strokeOpacity={0.28}
                    strokeWidth={11}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    ref={microDrillPathRef}
                    data-testid="micro-drill-path"
                    d={microDrillPathD}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ filter: 'drop-shadow(0 0 6px #38bdf8)' }}
                  />
                  <circle
                    ref={microDrillTipRef}
                    r={6.5}
                    fill="#0ea5e9"
                    stroke={haloStrokeColor}
                    strokeWidth={2}
                    style={{ opacity: 0 }}
                  />
                </g>
              )}
            </g>
          </g>
        </svg>

        {/* Numbered Spatial Callout Anchors (① ② ③) + Region Spotlight Rings */}
        {traceVisible && (
          <TraceAnchorPinsOverlay
            anchors={traceAnchors}
            anchorOffsets={anchorOffsets}
            activeStepHighlight={activeStepHighlight}
            pinnedStepIndex={pinnedStepIndex}
            viewport={viewport}
            theme={theme}
            defaultStrokeColor={defaultStrokeColor}
            onHoverStep={setHoveredStepIndex}
            onTogglePinStep={(stepIndex) => {
              const nextPin = pinnedStepIndex === stepIndex ? null : stepIndex;
              setPinnedStepIndex(nextPin);
              jumpToStep(stepIndex, false);
            }}
            onAnchorOffsetChange={setAnchorOffset}
          />
        )}
      </div>

      {/* 2.2x Local Optical Magnifier Loupe mounted outside z-10 stacking context so panels never occlude it */}
      {traceVisible && magnifierEnabled && activeFocusAnchor && (
        <TraceMagnifierLoupe
          anchor={activeFocusAnchor}
          anchorOffset={anchorOffsets?.[activeFocusAnchor.id]}
          anchorOffsets={anchorOffsets}
          viewport={viewport}
          viewportSize={viewportSize}
          pageWidth={pageWidth}
          pageHeight={pageHeight}
          theme={theme}
          strokes={strokes}
          {...(referenceImages ? { referenceImages } : {})}
          paperBackground={paperBackground}
          traceAnchors={traceAnchors}
          traceLabels={traceLabels}
          vectorPaths={tracePaths}
          vectorOffset={vectorOffset}
          vectorVisible={vectorOverlayVisible}
          currentStepIndex={currentStepIndex}
          traceOpacity={traceOpacity}
          defaultColor={defaultStrokeColor}
        />
      )}
    </>
  );
}
