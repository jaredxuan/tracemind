import { useMemo } from 'react';
import { Flame } from 'lucide-react';
import { computeGridMetrics } from '../core/vision/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { useTelemetryStore } from '../store/useTelemetryStore.ts';

export function FrictionHeatmapLayer() {
  const showFrictionHeatmap = useTelemetryStore((s) => s.showFrictionHeatmap);
  const cellHeatScores = useTelemetryStore((s) => s.cellHeatScores);

  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const viewport = useCanvasStore((s) => s.viewport);

  const svgWidth = Math.max(1, viewportSize.width);
  const svgHeight = Math.max(1, viewportSize.height);

  const hotCells = useMemo(() => {
    if (!showFrictionHeatmap) return [];
    const metrics = computeGridMetrics(svgWidth, svgHeight);
    return metrics.cells
      .map((cell) => ({
        ...cell,
        score: cellHeatScores[cell.label] ?? 0,
      }))
      .filter((entry) => entry.score > 0);
  }, [cellHeatScores, showFrictionHeatmap, svgHeight, svgWidth]);

  if (!showFrictionHeatmap) {
    return null;
  }

  return (
    <div
      data-testid="friction-heatmap-layer"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-hidden"
    >
      <svg
        data-testid="friction-heatmap-svg"
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        className="w-full h-full"
      >
        <defs>
          <clipPath id="tracemind-heatmap-page-clip">
            <rect x={0} y={0} width={svgWidth} height={svgHeight} />
          </clipPath>
          <radialGradient id="tracemind-heat-mild" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.34" />
            <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="tracemind-heat-medium" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f97316" stopOpacity="0.48" />
            <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="tracemind-heat-high" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ef4444" stopOpacity="0.62" />
            <stop offset="48%" stopColor="#f97316" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g
          data-testid="friction-heatmap-viewport-transform"
          transform={`translate(${viewport.offsetX} ${viewport.offsetY}) scale(${viewport.scale})`}
        >
          <g clipPath="url(#tracemind-heatmap-page-clip)">
            {hotCells.map((cell) => {
              const cx = cell.x + cell.width / 2;
              const cy = cell.y + cell.height / 2;
              const rx = cell.width * 0.88;
              const ry = cell.height * 0.88;
              const gradId =
                cell.score >= 0.65
                  ? 'tracemind-heat-high'
                  : cell.score >= 0.35
                    ? 'tracemind-heat-medium'
                    : 'tracemind-heat-mild';

              return (
                <g key={cell.label} data-testid={`heatmap-cell-${cell.label}`}>
                  <ellipse
                    cx={cx}
                    cy={cy}
                    rx={rx}
                    ry={ry}
                    fill={`url(#${gradId})`}
                    fillOpacity={0.35 + cell.score * 0.65}
                  />
                  {cell.score >= 0.45 && (
                    <g opacity={0.85}>
                      <rect
                        x={cell.x + 4}
                        y={cell.y + 4}
                        width={26}
                        height={15}
                        rx={5}
                        fill="rgba(239, 68, 68, 0.82)"
                      />
                      <text
                        x={cell.x + 17}
                        y={cell.y + 11.5}
                        fill="#ffffff"
                        fontSize={9}
                        fontWeight={700}
                        textAnchor="middle"
                        dominantBaseline="central"
                        style={{
                          fontFamily:
                            'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                        }}
                      >
                        {cell.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        </g>
      </svg>
    </div>
  );
}

export function FrictionHeatmapToggle() {
  const showFrictionHeatmap = useTelemetryStore((s) => s.showFrictionHeatmap);
  const hasAnomaly = useTelemetryStore((s) => s.hasAnomaly);
  const promptDigest = useTelemetryStore((s) => s.promptDigest);
  const toggleFrictionHeatmap = useTelemetryStore((s) => s.toggleFrictionHeatmap);

  return (
    <button
      type="button"
      data-testid="heatmap-toggle-button"
      aria-pressed={showFrictionHeatmap}
      title={
        promptDigest
          ? `${showFrictionHeatmap ? '点击隐藏' : '点击显示'}思维摩擦热力图 · ${promptDigest}`
          : `${showFrictionHeatmap ? '点击隐藏' : '点击显示'}思维摩擦热力图（实时标注擦除/停顿/抖动热点）`
      }
      onClick={toggleFrictionHeatmap}
      className={`fixed bottom-32 right-4 lg:bottom-4 lg:right-4 z-20 flex items-center gap-1.5 h-9 px-3 rounded-2xl border text-xs font-medium shadow-md shadow-zinc-900/5 backdrop-blur-xl transition-colors duration-200 ${
        showFrictionHeatmap
          ? 'border-amber-400/90 bg-amber-50/95 text-amber-800 dark:border-amber-500/60 dark:bg-amber-950/85 dark:text-amber-200 dark:shadow-black/40'
          : 'border-zinc-200/90 bg-white/90 text-zinc-700 hover:bg-zinc-100/95 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:text-zinc-200 dark:hover:bg-zinc-800/90 dark:shadow-black/40'
      }`}
    >
      <Flame
        className={`w-3.5 h-3.5 shrink-0 ${
          showFrictionHeatmap
            ? 'text-orange-500'
            : hasAnomaly
              ? 'text-amber-500'
              : 'text-zinc-400 dark:text-zinc-500'
        }`}
      />
      <span>摩擦热力图</span>
      {hasAnomaly && (
        <span
          data-testid="heatmap-anomaly-dot"
          className="w-1.5 h-1.5 rounded-full bg-orange-500 shrink-0"
        />
      )}
    </button>
  );
}
