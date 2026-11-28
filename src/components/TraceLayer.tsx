import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { ANALYSIS_MODE_META, computeTotalTraceSteps } from '../core/ai/index.ts';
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

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const traceVisible = useAiTraceStore((s) => s.traceVisible);
  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);
  const isPlaying = useAiTraceStore((s) => s.isPlaying);
  const currentStepIndex = useAiTraceStore((s) => s.currentStepIndex);
  const playbackRevision = useAiTraceStore((s) => s.playbackRevision);
  const practiceModeEnabled = useAiTraceStore((s) => s.practiceModeEnabled);
  const highlightDeviations = useAiTraceStore((s) => s.highlightDeviations);
  const evaluationResult = useAiTraceStore((s) => s.evaluationResult);
  const advanceStep = useAiTraceStore((s) => s.advanceStep);
  const resetPlaybackForPage = useAiTraceStore((s) => s.resetPlaybackForPage);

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

  useEffect(() => {
    if (lastPageIdRef.current !== activePageId) {
      lastPageIdRef.current = activePageId;
      pausedProgressRef.current = 0;
      resetPlaybackForPage(activePageId);
    }
  }, [activePageId, resetPlaybackForPage]);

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

  // Reset sub-stroke progress when step changes or user seeks/replays
  useEffect(() => {
    if (
      lastRevisionRef.current !== playbackRevision ||
      lastStepRef.current !== currentStepIndex
    ) {
      pausedProgressRef.current = 0;
      lastRevisionRef.current = playbackRevision;
      lastStepRef.current = currentStepIndex;
    }
  }, [currentStepIndex, playbackRevision]);

  // Synchronize static stroke-dasharray / stroke-dashoffset and run rAF drawing playback
  useEffect(() => {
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
      const labelOnlyTimer = window.setTimeout(() => {
        advanceStep(totalSteps);
      }, 450);
      return () => window.clearTimeout(labelOnlyTimer);
    }

    const durationMs = Math.max(450, Math.min(1650, activeLen * 2.8));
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
    advanceStep,
    currentStepIndex,
    isPlaying,
    playbackRevision,
    session,
    totalSteps,
    tracePaths,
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

  return (
    <div
      data-testid="trace-layer"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-hidden"
    >
      <svg
        data-testid="trace-layer-svg"
        viewBox={`0 0 ${session.snapshotWidth} ${session.snapshotHeight}`}
        preserveAspectRatio="none"
        className="w-full h-full"
      >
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
              const clampedX = Math.max(24, Math.min(session.snapshotWidth - 24, label.x));
              const clampedY = Math.max(20, Math.min(session.snapshotHeight - 20, label.y));

              return (
                <text
                  key={label.id}
                  data-testid={`trace-label-${index}`}
                  x={clampedX}
                  y={clampedY}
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
      </svg>
    </div>
  );
}
