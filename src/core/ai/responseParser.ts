import { synthesizeAnchorsFromTrace } from './anchorSynthesis.ts';
import {
  ANALYSIS_MODE_META,
  AiClientError,
  GeminiApiError,
  type AiErrorCode,
  type AiProviderId,
  type AiScanResult,
  type AnalysisMode,
  type SocraticTier,
  type TraceAnchorItem,
  type TraceLabelItem,
  type TracePathStep,
} from './types.ts';

const SVG_PATH_DATA_PATTERN = /^[Mm]\s*[0-9eEMmZzLlHhVvCcSsQqTtAa.,\s+-]+$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{3,8}$/;

function parseTierField(raw: unknown): SocraticTier | undefined {
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim().length > 0
        ? Number(raw.trim())
        : NaN;
  if (num === 1 || num === 2 || num === 3) {
    return num;
  }
  return undefined;
}

function parseHintField(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function computeBalancedTier(index: number, total: number): SocraticTier {
  if (total <= 1) {
    return 1;
  }
  if (total === 2) {
    return index === 0 ? 1 : 3;
  }
  const bucket = Math.floor((Math.max(0, index) * 3) / total) + 1;
  if (bucket <= 1) {
    return 1;
  }
  if (bucket === 2) {
    return 2;
  }
  return 3;
}

function createProviderError(
  code: AiErrorCode,
  message: string,
  provider: AiProviderId,
  status?: number,
  options?: ErrorOptions,
): AiClientError {
  if (provider === 'gemini') {
    return new GeminiApiError(code, message, status, options);
  }
  return new AiClientError(code, message, provider, status, options);
}

export function isValidSvgPathData(d: string): boolean {
  const trimmed = d.trim();
  if (trimmed.length < 4 || trimmed.length > 20000) {
    return false;
  }
  return SVG_PATH_DATA_PATTERN.test(trimmed);
}

function extractBalancedJsonObjects(source: string): string[] {
  const results: string[] = [];
  let cursor = 0;

  while (cursor < source.length) {
    const start = source.indexOf('{', cursor);
    if (start === -1) break;

    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;

    for (let i = start; i < source.length; i += 1) {
      const ch = source[i]!;
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }

    if (end !== -1) {
      results.push(source.slice(start, end + 1));
      cursor = end + 1;
    } else {
      cursor = start + 1;
    }
  }

  return results;
}

function tryPickValidJsonObject(candidates: readonly string[]): string | null {
  let firstValidObject: string | null = null;
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        continue;
      }
      if ('diagnosis' in parsed) {
        return candidate;
      }
      if (firstValidObject === null) {
        firstValidObject = candidate;
      }
    } catch {
      // Ignore malformed prose-brace snippet and try next candidate
    }
  }
  return firstValidObject;
}

export function stripJsonCodeFence(text: string): string {
  const withoutThink = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const anchoredMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(withoutThink);
  if (anchoredMatch?.[1]) {
    const inner = anchoredMatch[1].trim();
    const fromInner = tryPickValidJsonObject([inner, ...extractBalancedJsonObjects(inner)]);
    if (fromInner) return fromInner;
    return inner;
  }

  const fenceCandidates: string[] = [];
  for (const m of withoutThink.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/gi)) {
    const block = m[1]?.trim();
    if (block) {
      fenceCandidates.push(block, ...extractBalancedJsonObjects(block));
    }
  }
  const fromFences = tryPickValidJsonObject(fenceCandidates);
  if (fromFences) {
    return fromFences;
  }

  const extracted = tryPickValidJsonObject([
    withoutThink,
    ...extractBalancedJsonObjects(withoutThink),
  ]);
  if (extracted) {
    return extracted;
  }

  return withoutThink;
}

type SvgNumericRole = 'x' | 'y' | 'flag';

function walkSvgPathTokens(
  d: string,
  onCommand: ((cmd: string) => void) | null,
  onNumber: (rawToken: string, value: number, role: SvgNumericRole) => void,
): void {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return;

  let cmd = '';
  let paramIndex = 0;

  for (const tk of tokens) {
    if (/^[a-zA-Z]$/.test(tk)) {
      cmd = tk;
      paramIndex = 0;
      onCommand?.(tk);
      continue;
    }
    let role: SvgNumericRole;
    if (cmd === 'H' || cmd === 'h') {
      role = 'x';
    } else if (cmd === 'V' || cmd === 'v') {
      role = 'y';
    } else if (cmd === 'A' || cmd === 'a') {
      const slot = paramIndex % 7;
      role = slot === 0 || slot === 5 ? 'x' : slot === 1 || slot === 6 ? 'y' : 'flag';
    } else {
      role = paramIndex % 2 === 0 ? 'x' : 'y';
    }
    paramIndex += 1;
    onNumber(tk, Number(tk), role);
  }
}

function extractSvgCoordinateAxes(d: string): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  walkSvgPathTokens(d, null, (_tk, val, role) => {
    if (!Number.isFinite(val) || role === 'flag') return;
    if (role === 'x') xs.push(val);
    else ys.push(val);
  });
  return { xs, ys };
}

function rescaleSvgPathData(d: string, scaleX: number, scaleY: number): string {
  const out: string[] = [];
  walkSvgPathTokens(
    d,
    (cmd) => {
      out.push(cmd);
    },
    (rawToken, val, role) => {
      if (!Number.isFinite(val) || role === 'flag') {
        out.push(rawToken);
        return;
      }
      const factor = role === 'x' ? scaleX : scaleY;
      out.push(String(Math.round(val * factor)));
    },
  );
  return out.length > 0 ? out.join(' ') : d;
}

export function computeTotalTraceSteps(
  tracePaths: readonly TracePathStep[],
  traceLabels: readonly TraceLabelItem[],
  traceAnchors: readonly TraceAnchorItem[] = [],
): number {
  let maxLabelStep = -1;
  for (const label of traceLabels) {
    if (label.stepIndex > maxLabelStep) {
      maxLabelStep = label.stepIndex;
    }
  }
  let maxAnchorStep = -1;
  for (const anchor of traceAnchors) {
    if (anchor.stepIndex > maxAnchorStep) {
      maxAnchorStep = anchor.stepIndex;
    }
  }
  return Math.max(tracePaths.length, maxLabelStep + 1, maxAnchorStep + 1, 0);
}

export interface ContentBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface ParseStructuredScanOptions {
  readonly canvasWidth?: number;
  readonly canvasHeight?: number;
  readonly contentBounds?: ContentBounds | undefined;
  readonly allowEmptyOverlays?: boolean;
}

function distancePointToBounds(x: number, y: number, bounds: ContentBounds): number {
  const dx = x < bounds.minX ? bounds.minX - x : x > bounds.maxX ? x - bounds.maxX : 0;
  const dy = y < bounds.minY ? bounds.minY - y : y > bounds.maxY ? y - bounds.maxY : 0;
  return Math.hypot(dx, dy);
}

function extractMentionedGridBoxes(
  text: string,
  targetW: number,
  targetH: number,
): ContentBounds[] {
  const boxes: ContentBounds[] = [];
  const seen = new Set<string>();
  const cellW = targetW / 10;
  const cellH = targetH / 10;
  for (const m of text.matchAll(/\b([A-J])(10|[1-9])\b/g)) {
    const col = m[1]!.charCodeAt(0) - 65;
    const row = Number(m[2]!) - 1;
    const key = `${col}:${row}`;
    if (seen.has(key)) continue;
    seen.add(key);
    boxes.push({
      minX: col * cellW,
      minY: row * cellH,
      maxX: (col + 1) * cellW,
      maxY: (row + 1) * cellH,
    });
  }
  return boxes;
}

/**
 * Prevents top-left `A1` pixel coordinates (x, y <= 100) from being misidentified as
 * `[0..100]` percentages and falsely blown up across the canvas.
 */
function shouldScalePercentCoordinates(params: {
  readonly meanX: number;
  readonly meanY: number;
  readonly targetW: number;
  readonly targetH: number;
  readonly diagnosis: string;
  readonly anchors: readonly TraceAnchorItem[];
  readonly labels: readonly TraceLabelItem[];
  readonly contentBounds?: ContentBounds | undefined;
}): boolean {
  const { meanX, meanY, targetW, targetH, diagnosis, anchors, labels, contentBounds } = params;
  const scaledX = (meanX * targetW) / 100;
  const scaledY = (meanY * targetH) / 100;

  const combinedText = [
    diagnosis,
    ...anchors.map((a) => `${a.title} ${a.detail}`),
    ...labels.map((l) => l.text),
  ].join(' ');
  const gridBoxes = extractMentionedGridBoxes(combinedText, targetW, targetH);

  if (gridBoxes.length > 0) {
    const mentionsOutsideTopLeft = gridBoxes.some((b) => b.minX > 105 || b.minY > 105);
    if (!mentionsOutsideTopLeft) {
      return false;
    }
    const rawDist =
      gridBoxes.reduce((sum, b) => sum + distancePointToBounds(meanX, meanY, b), 0) /
      gridBoxes.length;
    const scaledDist =
      gridBoxes.reduce((sum, b) => sum + distancePointToBounds(scaledX, scaledY, b), 0) /
      gridBoxes.length;
    return scaledDist + 20 < rawDist;
  }

  if (contentBounds) {
    if (contentBounds.minX <= 115 && contentBounds.minY <= 115) {
      return false;
    }
    const rawDist = distancePointToBounds(meanX, meanY, contentBounds);
    const scaledDist = distancePointToBounds(scaledX, scaledY, contentBounds);
    return scaledDist + 40 < rawDist;
  }

  // Without contentBounds or grid cell refs, avoid blowing up small corner drawings unless explicitly framed as centered/percentage output.
  return /(百分比|比例|居中|中心|percent|center)/i.test(combinedText) &&
    !/(左上|角落|\bA1\b)/i.test(combinedText);
}

export function parseStructuredScanJson(
  rawText: string,
  provider: AiProviderId,
  mode: AnalysisMode,
  model: string,
  providerLabel?: string,
  options?: ParseStructuredScanOptions,
): AiScanResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonCodeFence(rawText));
  } catch (error) {
    throw createProviderError(
      'INVALID_RESPONSE',
      '模型返回内容不是合法的 JSON 结构',
      provider,
      undefined,
      { cause: error },
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw createProviderError(
      'INVALID_RESPONSE',
      '解析后的 JSON 根节点不是对象',
      provider,
    );
  }

  const record = parsed as Record<string, unknown>;
  const diagnosis = typeof record.diagnosis === 'string' ? record.diagnosis.trim() : '';
  if (!diagnosis) {
    throw createProviderError(
      'INVALID_RESPONSE',
      '响应缺少有效的 diagnosis 诊断说明',
      provider,
    );
  }

  const rawPaths = Array.isArray(record.tracePaths) ? record.tracePaths : [];
  const rawLabels = Array.isArray(record.traceLabels) ? record.traceLabels : [];
  const rawAnchors = Array.isArray(record.traceAnchors) ? record.traceAnchors : [];

  if (
    !options?.allowEmptyOverlays &&
    !Array.isArray(record.tracePaths) &&
    !Array.isArray(record.traceLabels) &&
    !Array.isArray(record.traceAnchors)
  ) {
    throw createProviderError(
      'INVALID_RESPONSE',
      '响应缺少 traceAnchors、tracePaths 或 traceLabels 字段',
      provider,
    );
  }

  const fallbackColor = ANALYSIS_MODE_META[mode].defaultStrokeColor;
  const sanitizedPaths: TracePathStep[] = [];
  rawPaths.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      return;
    }
    const entry = item as Record<string, unknown>;
    const d = typeof entry.d === 'string' ? entry.d.trim() : '';
    const stepLabel =
      typeof entry.stepLabel === 'string' && entry.stepLabel.trim().length > 0
        ? entry.stepLabel.trim()
        : `步骤 ${index + 1}`;
    const rawColor = typeof entry.color === 'string' ? entry.color.trim() : '';
    const color = HEX_COLOR_PATTERN.test(rawColor) ? rawColor : undefined;
    const tier = parseTierField(entry.tier);
    const hint = parseHintField(entry.hint);

    if (isValidSvgPathData(d)) {
      sanitizedPaths.push({
        id: `trace-step-${index + 1}`,
        d,
        stepLabel,
        ...(color ? { color } : {}),
        ...(tier !== undefined ? { tier } : {}),
        ...(hint ? { hint } : {}),
      });
    }
  });

  // Backward-compatible 3-tier fallback when small/legacy models omit explicit tier fields
  const tieredPaths: ReadonlyArray<TracePathStep & { readonly tier: SocraticTier }> =
    sanitizedPaths.map((step, index) => ({
      ...step,
      tier: step.tier ?? computeBalancedTier(index, sanitizedPaths.length),
    }));

  const sanitizedLabels: TraceLabelItem[] = [];
  rawLabels.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      return;
    }
    const entry = item as Record<string, unknown>;
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';
    const x = typeof entry.x === 'number' && Number.isFinite(entry.x) ? entry.x : NaN;
    const y = typeof entry.y === 'number' && Number.isFinite(entry.y) ? entry.y : NaN;
    if (!text || Number.isNaN(x) || Number.isNaN(y)) {
      return;
    }

    const rawColor = typeof entry.color === 'string' ? entry.color.trim() : '';
    const color = HEX_COLOR_PATTERN.test(rawColor) ? rawColor : fallbackColor;
    const rawSize =
      typeof entry.fontSize === 'number' && Number.isFinite(entry.fontSize)
        ? entry.fontSize
        : 20;
    const fontSize = Math.max(12, Math.min(56, Math.round(rawSize)));
    const rawStep =
      typeof entry.stepIndex === 'number' && Number.isFinite(entry.stepIndex)
        ? Math.floor(entry.stepIndex)
        : Math.max(0, tieredPaths.length - 1);
    const stepIndex = Math.max(0, Math.min(20, rawStep));
    const tier = parseTierField(entry.tier);
    const hint = parseHintField(entry.hint);

    sanitizedLabels.push({
      id: `trace-label-${index + 1}`,
      text,
      x,
      y,
      color,
      fontSize,
      stepIndex,
      ...(tier !== undefined ? { tier } : {}),
      ...(hint ? { hint } : {}),
    });
  });

  // Compact sparse stepIndex gaps beyond tieredPaths.length so playback does not stall on dead steps
  const basePostPathStep = tieredPaths.length;
  const sparseTailSteps = Array.from(
    new Set(
      sanitizedLabels
        .filter((lbl) => lbl.stepIndex >= basePostPathStep)
        .map((lbl) => lbl.stepIndex),
    ),
  ).sort((a, b) => a - b);

  const compactedLabels: TraceLabelItem[] =
    sparseTailSteps.length > 0
      ? sanitizedLabels.map((lbl) => {
          if (lbl.stepIndex < basePostPathStep) {
            return lbl;
          }
          const compactedOffset = sparseTailSteps.indexOf(lbl.stepIndex);
          return {
            ...lbl,
            stepIndex: basePostPathStep + Math.max(0, compactedOffset),
          };
        })
      : sanitizedLabels;

  const tailLabels = compactedLabels.filter((lbl) => lbl.stepIndex >= basePostPathStep);
  const normalizedLabels: TraceLabelItem[] = compactedLabels.map((lbl) => {
    if (lbl.tier !== undefined) {
      return lbl;
    }
    const matchedPath = tieredPaths[lbl.stepIndex];
    if (matchedPath) {
      return {
        ...lbl,
        tier: matchedPath.tier,
      };
    }
    const tailIdx = tailLabels.indexOf(lbl);
    return {
      ...lbl,
      tier: computeBalancedTier(Math.max(0, tailIdx), Math.max(1, tailLabels.length)),
    };
  });

  // Sanitize numbered spatial callout anchors (`traceAnchors`)
  const sanitizedAnchors: TraceAnchorItem[] = [];
  rawAnchors.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      return;
    }
    const entry = item as Record<string, unknown>;
    const x = typeof entry.x === 'number' && Number.isFinite(entry.x) ? entry.x : NaN;
    const y = typeof entry.y === 'number' && Number.isFinite(entry.y) ? entry.y : NaN;
    const title = typeof entry.title === 'string' ? entry.title.trim() : '';
    const detail = typeof entry.detail === 'string' ? entry.detail.trim() : '';
    if (Number.isNaN(x) || Number.isNaN(y) || (!title && !detail)) {
      return;
    }
    const numRaw =
      typeof entry.number === 'number' && Number.isFinite(entry.number)
        ? Math.max(1, Math.round(entry.number))
        : sanitizedAnchors.length + 1;
    const radius =
      typeof entry.radius === 'number' && Number.isFinite(entry.radius)
        ? Math.max(18, Math.min(96, Math.round(entry.radius)))
        : 36;
    const rawColor = typeof entry.color === 'string' ? entry.color.trim() : '';
    const color = HEX_COLOR_PATTERN.test(rawColor) ? rawColor : fallbackColor;
    const rawStep =
      typeof entry.stepIndex === 'number' && Number.isFinite(entry.stepIndex)
        ? Math.floor(entry.stepIndex)
        : index;
    const stepIndex = Math.max(0, Math.min(20, rawStep));
    const tier = parseTierField(entry.tier);
    const hint = parseHintField(entry.hint);

    sanitizedAnchors.push({
      id: `trace-anchor-${numRaw}-${index + 1}`,
      number: numRaw,
      x,
      y,
      radius,
      title: title || `关键点 ${numRaw}`,
      detail: detail || title || `步骤 ${numRaw}`,
      color,
      stepIndex,
      ...(tier !== undefined ? { tier } : {}),
      ...(hint ? { hint } : {}),
    });
  });

  const normalizedAnchors: TraceAnchorItem[] = sanitizedAnchors.map((anc, index) => ({
    ...anc,
    tier:
      anc.tier ??
      tieredPaths[anc.stepIndex]?.tier ??
      computeBalancedTier(index, Math.max(1, sanitizedAnchors.length)),
  }));

  if (
    !options?.allowEmptyOverlays &&
    tieredPaths.length === 0 &&
    normalizedLabels.length === 0 &&
    normalizedAnchors.length === 0
  ) {
    throw createProviderError(
      'INVALID_RESPONSE',
      'AI 未生成有效的锚点标注（traceAnchors）、引导路径（tracePaths）或文字标注（traceLabels）',
      provider,
    );
  }

  // Coordinate Sanity Guard: detect if a small VLM mistakenly output normalized [0..1] or [0..100] coordinates
  const targetW = options?.canvasWidth;
  const targetH = options?.canvasHeight;
  let finalPaths = tieredPaths;
  let finalLabels = normalizedLabels;
  let finalAnchors = normalizedAnchors;

  if (targetW && targetH && targetW >= 400 && targetH >= 300) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const p of tieredPaths) {
      const axes = extractSvgCoordinateAxes(p.d);
      xs.push(...axes.xs);
      ys.push(...axes.ys);
    }
    for (const l of normalizedLabels) {
      xs.push(l.x);
      ys.push(l.y);
    }
    for (const a of normalizedAnchors) {
      xs.push(a.x);
      ys.push(a.y);
    }

    const allNumbers = [...xs, ...ys];
    if (allNumbers.length >= 2) {
      const maxAbs = allNumbers.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const meanX = xs.length > 0 ? xs.reduce((s, v) => s + v, 0) / xs.length : 0;
      const meanY = ys.length > 0 ? ys.reduce((s, v) => s + v, 0) / ys.length : 0;
      let coordScaleX = 1;
      let coordScaleY = 1;
      if (maxAbs > 0 && maxAbs <= 1.05) {
        coordScaleX = targetW;
        coordScaleY = targetH;
      } else if (
        maxAbs > 1.05 &&
        maxAbs <= 100.5 &&
        (tieredPaths.length > 0 || normalizedAnchors.length > 0) &&
        shouldScalePercentCoordinates({
          meanX,
          meanY,
          targetW,
          targetH,
          diagnosis,
          anchors: normalizedAnchors,
          labels: normalizedLabels,
          contentBounds: options?.contentBounds,
        })
      ) {
        coordScaleX = targetW / 100;
        coordScaleY = targetH / 100;
      }

      if (coordScaleX !== 1 || coordScaleY !== 1) {
        finalPaths = tieredPaths.map((p) => ({
          ...p,
          d: rescaleSvgPathData(p.d, coordScaleX, coordScaleY),
        }));
      }

      finalLabels = normalizedLabels.map((l) => ({
        ...l,
        x: Math.max(16, Math.min(targetW - 16, Math.round(l.x * coordScaleX))),
        y: Math.max(16, Math.min(targetH - 16, Math.round(l.y * coordScaleY))),
      }));

      finalAnchors = normalizedAnchors.map((a) => ({
        ...a,
        x: Math.max(16, Math.min(targetW - 16, Math.round(a.x * coordScaleX))),
        y: Math.max(16, Math.min(targetH - 16, Math.round(a.y * coordScaleY))),
      }));
    }
  }

  const resolvedAnchors =
    finalAnchors.length > 0
      ? finalAnchors
      : synthesizeAnchorsFromTrace(finalPaths, finalLabels, fallbackColor);

  return {
    provider,
    ...(providerLabel ? { providerLabel } : {}),
    mode,
    model,
    diagnosis,
    traceAnchors: resolvedAnchors,
    tracePaths: finalPaths,
    traceLabels: finalLabels,
  };
}

export function mapHttpFailureToAiError(
  status: number,
  statusText: string,
  responseJson: unknown,
  provider: AiProviderId,
  model: string,
): AiClientError {
  const errObj = responseJson as { error?: { message?: string } } | null;
  const apiErrMsg = errObj?.error?.message ?? `HTTP ${status} ${statusText}`;
  const rawJsonStr = responseJson ? JSON.stringify(responseJson) : '';

  const isInvalidKey400 =
    status === 400 &&
    (/api key not valid/i.test(apiErrMsg) ||
      /api_key_invalid/i.test(rawJsonStr) ||
      /invalid.*api.?key/i.test(apiErrMsg));

  if (status === 401 || status === 403 || isInvalidKey400) {
    return createProviderError(
      'UNAUTHORIZED',
      `API Key 无效或鉴权失败（${status}）：${apiErrMsg}`,
      provider,
      status,
    );
  }
  if (status === 402) {
    return createProviderError(
      'INSUFFICIENT_BALANCE',
      `账户余额不足或付费额度已耗尽（402），请充值或切换其他模型服务商：${apiErrMsg}`,
      provider,
      status,
    );
  }
  if (status === 404) {
    return createProviderError(
      'MODEL_NOT_FOUND',
      `模型 "${model}" 或请求地址不可用（404），请在 API 设置中检查模型或端点：${apiErrMsg}`,
      provider,
      status,
    );
  }
  if (status === 429) {
    return createProviderError(
      'RATE_LIMITED',
      `API 请求配额或并发已达上限（429），请稍后再试：${apiErrMsg}`,
      provider,
      status,
    );
  }
  if (status >= 500) {
    return createProviderError(
      'SERVER_ERROR',
      `服务端暂时不可用（${status}）：${apiErrMsg}`,
      provider,
      status,
    );
  }
  return createProviderError(
    'BAD_REQUEST',
    `请求参数被拒绝（${status}）：${apiErrMsg}`,
    provider,
    status,
  );
}
