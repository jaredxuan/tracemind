import type {
  AiScanResult,
  SocraticTier,
  TraceAnchorItem,
  TraceLabelItem,
  TracePathStep,
} from './types.ts';

function extractRepresentativePointFromPath(d: string): { x: number; y: number } | null {
  const nums = d.match(/[-+]?(?:\d*\.\d+|\d+\.?)/g)?.map(Number).filter(Number.isFinite);
  if (!nums || nums.length < 2) {
    return null;
  }
  if (nums.length >= 4) {
    // Prefer midpoint of simple segment paths (e.g. M x1 y1 L x2 y2)
    return {
      x: Math.round((nums[0]! + nums[nums.length - 2]!) * 0.5),
      y: Math.round((nums[1]! + nums[nums.length - 1]!) * 0.5),
    };
  }
  return { x: Math.round(nums[0]!), y: Math.round(nums[1]!) };
}

/**
 * Derives numbered callout anchors (① ② ③) cleanly when a legacy/third-party model
 * omits `traceAnchors` and only outputs `tracePaths` / `traceLabels`.
 */
export function synthesizeAnchorsFromTrace(
  tracePaths: readonly TracePathStep[],
  traceLabels: readonly TraceLabelItem[],
  defaultColor: string,
): TraceAnchorItem[] {
  const anchors: TraceAnchorItem[] = [];
  const totalSteps = Math.max(
    tracePaths.length,
    traceLabels.reduce((max, l) => Math.max(max, l.stepIndex + 1), 0),
  );

  for (let stepIdx = 0; stepIdx < totalSteps; stepIdx += 1) {
    const pathStep = tracePaths[stepIdx];
    const matchedLabels = traceLabels.filter((l) => l.stepIndex === stepIdx);
    const firstLabel = matchedLabels[0];
    const pathPt = pathStep ? extractRepresentativePointFromPath(pathStep.d) : null;
    const anchorPt = firstLabel
      ? pathPt ?? { x: firstLabel.x, y: firstLabel.y }
      : pathPt;

    if (!anchorPt) {
      continue;
    }

    const num = anchors.length + 1;
    const labelText = matchedLabels.map((l) => l.text).join(' · ');
    const title = pathStep?.stepLabel ?? (firstLabel?.text || `关键步骤 ${num}`);
    const detailParts = [
      pathStep?.hint,
      firstLabel?.hint,
      labelText && labelText !== title ? `标注要素：${labelText}` : undefined,
    ].filter((v): v is string => Boolean(v && v.trim().length > 0));

    const tier: SocraticTier | undefined = pathStep?.tier ?? firstLabel?.tier;
    const hint = pathStep?.hint ?? firstLabel?.hint;
    const color = pathStep?.color ?? firstLabel?.color ?? defaultColor;

    anchors.push({
      id: `anchor-synth-${num}`,
      number: num,
      x: anchorPt.x,
      y: anchorPt.y,
      radius: 36,
      title,
      detail: detailParts.join(' — ') || title,
      color,
      stepIndex: stepIdx,
      ...(tier !== undefined ? { tier } : {}),
      ...(hint ? { hint } : {}),
    });
  }

  return anchors;
}

/**
 * Resolves numbered callout anchors from any `AiScanResult`, synthesizing automatically
 * for legacy or minimal responses.
 */
export function resolveScanAnchors(
  result: AiScanResult,
  defaultColor = '#10b981',
): readonly TraceAnchorItem[] {
  if (result.traceAnchors && result.traceAnchors.length > 0) {
    return result.traceAnchors;
  }
  return synthesizeAnchorsFromTrace(result.tracePaths, result.traceLabels, defaultColor);
}
