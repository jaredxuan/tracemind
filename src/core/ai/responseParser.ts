import {
  ANALYSIS_MODE_META,
  AiClientError,
  GeminiApiError,
  type AiErrorCode,
  type AiProviderId,
  type AiScanResult,
  type AnalysisMode,
  type TraceLabelItem,
  type TracePathStep,
} from './types.ts';

const SVG_PATH_DATA_PATTERN = /^[Mm]\s*[0-9MmZzLlHhVvCcSsQqTtAa.,\s+-]+$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{3,8}$/;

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

export function stripJsonCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch?.[1]?.trim() ?? trimmed;
}

export function computeTotalTraceSteps(
  tracePaths: readonly TracePathStep[],
  traceLabels: readonly TraceLabelItem[],
): number {
  let maxLabelStep = -1;
  for (const label of traceLabels) {
    if (label.stepIndex > maxLabelStep) {
      maxLabelStep = label.stepIndex;
    }
  }
  return Math.max(tracePaths.length, maxLabelStep + 1, 0);
}

export function parseStructuredScanJson(
  rawText: string,
  provider: AiProviderId,
  mode: AnalysisMode,
  model: string,
  providerLabel?: string,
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

  if (!Array.isArray(record.tracePaths) && !Array.isArray(record.traceLabels)) {
    throw createProviderError(
      'INVALID_RESPONSE',
      '响应缺少 tracePaths 或 traceLabels 字段',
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

    if (isValidSvgPathData(d)) {
      sanitizedPaths.push({
        id: `trace-step-${index + 1}`,
        d,
        stepLabel,
        ...(color ? { color } : {}),
      });
    }
  });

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
        : Math.max(0, sanitizedPaths.length - 1);
    const stepIndex = Math.max(0, Math.min(20, rawStep));

    sanitizedLabels.push({
      id: `trace-label-${index + 1}`,
      text,
      x,
      y,
      color,
      fontSize,
      stepIndex,
    });
  });

  // Compact sparse stepIndex gaps beyond tracePaths.length so playback does not stall on dead steps
  const basePostPathStep = sanitizedPaths.length;
  const sparseTailSteps = Array.from(
    new Set(
      sanitizedLabels
        .filter((lbl) => lbl.stepIndex >= basePostPathStep)
        .map((lbl) => lbl.stepIndex),
    ),
  ).sort((a, b) => a - b);

  const normalizedLabels: TraceLabelItem[] =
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

  if (sanitizedPaths.length === 0 && normalizedLabels.length === 0) {
    throw createProviderError(
      'INVALID_RESPONSE',
      'AI 未生成有效的标注路径（tracePaths）或文字标注（traceLabels）',
      provider,
    );
  }

  return {
    provider,
    ...(providerLabel ? { providerLabel } : {}),
    mode,
    model,
    diagnosis,
    tracePaths: sanitizedPaths,
    traceLabels: normalizedLabels,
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
