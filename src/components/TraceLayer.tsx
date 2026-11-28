import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  ANALYSIS_MODE_META,
  clampTraceLabelCoordinates,
  computeTotalTraceSteps,
} from '../core/ai/index.ts';
import { resolveStrokeDisplayColor } from '../core/canvas/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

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

export function TraceLayer() {
  const activePageId = useCanvasStore((s) => s.activePageId);
  const theme = useCanvasStore((s) => s.theme);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const viewport = useCanvasStore((s) => s.viewport);

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const traceVisible = useAiTraceStore((s) => s.traceVisible);
  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);
  const tracePlaybackSpeed = useAiTraceStore((s) => s.tracePlaybackSpeed);
  const isPlaying = useAiTraceStore((s) => s.isPlaying);
  const currentStepIndex = useAiTraceStore((s) => s.currentStepIndex);
  const playbackRevision = useAiTraceStore((s) => s.playbackRevision);
  const practiceModeEnabled = useAiTraceStore((s) => s.practiceModeEnabled);
  const highlightDeviations = useAiTraceStore((s) => s.highlightDeviations);
  const evaluationResult = useAiTraceStore((s) => s.evaluationResult);
  const advanceStep = useAiTraceStore((s) => s.advanceStep);

  const session = sessionsByPage[activePageId];
  const tracePaths = useMemo(
    () => session?.result.tracePaths ?? [],
    [session],
  );
  const traceLabels = useMemo(
    () => session?.result.traceLabels ?? [],
    [session],
  );
  const totalSteps = useMemo(
    () => computeTotalTraceSteps(tracePaths, traceLabels),
    [traceLabels, tracePaths],
  );

  const pathRefs = useRef<Array<SVGPathElement | null>>([]);
  const pathLengthsRef = useRef<number[]>([]);
  const tipDotRef = useRef<SVGCircleElement | null>(null);
  const pausedProgressRef = useRef<number>(0);
  const lastRevisionRef = useRef<number>(playbackRevision);
  const lastStepRef = useRef<number>(currentStepIndex);
  const lastPageIdRef = useRef<string>(activePageId);

  // Re-measure path lengths whenever a new scan session arrives
  useLayoutEffect(() => {
    if (!session) {
      pathLengthsRef.current = [];
      return;
    }
    pathLengthsRef.current = tracePaths.map((_, idx) =>
      measureSvgPathLength(pathRefs.current[idx] ?? null),
    );
  }, [session, tracePaths]);

  // Synchronize static stroke-dasharray / stroke-dashoffset and run rAF drawing playback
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

    if (!session || !traceVisible || totalSteps === 0) {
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
      applyStaticOffsets(pausedProgressRef.current);
      hideTip();
      return;
    }

    applyStaticOffsets(pausedProgressRef.current);

    const activeEl =
      currentStepIndex < pathCount ? pathRefs.current[currentStepIndex] : null;
    const activeLen = lengths[currentStepIndex] ?? 200;

    // Label-only step (no accompanying SVG path at this stepIndex): reveal smoothly and advance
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
  ]);

  const deviatedSegments = evaluationResult?.deviatedSegments ?? [];
  const showDeviations =
    practiceModeEnabled && highlightDeviations && deviatedSegments.length > 0;

  if (!session || totalSteps === 0 || (!traceVisible && !showDeviations)) {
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

  const haloStrokeColor = theme === 'dark' ? '#0f1117' : '#fafaf9';

  const svgWidth = Math.max(1, viewportSize.width);
  const svgHeight = Math.max(1, viewportSize.height);

  return (
    <div
      data-testid="trace-layer"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-hidden"
    >
      <svg
        data-testid="trace-layer-svg"
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        className="w-full h-full"
      >
        <defs>
          <clipPath id="tracemind-trace-page-clip">
            <rect x={0} y={0} width={svgWidth} height={svgHeight} />
          </clipPath>
        </defs>
        <g
          data-testid="trace-layer-viewport-transform"
          transform={`translate(${viewport.offsetX} ${viewport.offsetY}) scale(${viewport.scale})`}
        >
          <g clipPath="url(#tracemind-trace-page-clip)">
            {traceVisible && (
              <g style={{ opacity: traceOpacity / 100 }} className="transition-opacity duration-150">
                {tracePaths.map((step, index) => {
                  const isActive = index === currentStepIndex && isPlaying;
                  const isPending = index > currentStepIndex;
                  const color = step.color
                    ? resolveStrokeDisplayColor(step.color, theme)
                    : defaultStrokeColor;

                  return (
                    <path
                      key={step.id}
                      ref={(el) => {
                        pathRefs.current[index] = el;
                      }}
                      data-testid={`trace-path-${index}`}
                      d={step.d}
                      fill="none"
                      stroke={color}
                      strokeWidth={isActive ? 3.5 : 2.75}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{
                        opacity: isPending ? 0 : 1,
                        filter: isActive ? `drop-shadow(0 0 4px ${color})` : undefined,
                      }}
                    />
                  );
                })}

                {/* Handwritten / Note-style Text Labels */}
                {traceLabels.map((label, index) => {
                  const isRevealed = label.stepIndex <= currentStepIndex;
                  const resolvedColor = resolveStrokeDisplayColor(label.color, theme);
                  const clamped = clampTraceLabelCoordinates(
                    label.x,
                    label.y,
                    svgWidth,
                    svgHeight,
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
                        fontFamily:
                          '"Segoe Print", "KaiTi", "STKaiti", "PingFang SC", cursive, sans-serif',
                        paintOrder: 'stroke',
                        opacity: isRevealed ? 1 : 0,
                        transform: isRevealed ? 'scale(1)' : 'scale(0.92)',
                        transformBox: 'fill-box',
                        transformOrigin: 'center',
                        transition: 'opacity 260ms ease, transform 260ms ease',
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
          </g>
        </g>
      </svg>
    </div>
  );
}
