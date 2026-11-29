import type { GridSnapshotResult } from '../vision/gridSnapshot.ts';
import { buildUnifiedScanInstruction } from './prompts.ts';
import {
  mapHttpFailureToAiError,
  parseStructuredScanJson,
} from './responseParser.ts';
import {
  isOfficialGeminiEndpoint,
  loadStoredApiKey,
  loadStoredModel,
  validateApiKeyForProvider,
} from './settings.ts';
import {
  AiClientError,
  DEFAULT_GEMINI_MODEL,
  GeminiApiError,
  type AiProviderId,
  type AnalysisMode,
  type GeminiScanResult,
  type GuidanceMode,
} from './types.ts';

export const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

export function buildAnalysisPrompt(
  mode: AnalysisMode,
  width: number,
  height: number,
  userPrompt?: string,
  telemetryDigest?: string,
  guidanceMode?: GuidanceMode,
): string {
  return buildUnifiedScanInstruction({
    mode,
    width,
    height,
    userPrompt,
    telemetryDigest,
    guidanceMode,
    isVisionInput: true,
  });
}

export function buildGeminiRequestBody(
  snapshot: GridSnapshotResult,
  mode: AnalysisMode,
  userPrompt?: string,
  telemetryDigest?: string,
  guidanceMode?: GuidanceMode,
): Record<string, unknown> {
  return {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: buildAnalysisPrompt(
              mode,
              snapshot.width,
              snapshot.height,
              userPrompt,
              telemetryDigest,
              guidanceMode,
            ),
          },
          {
            inline_data: {
              mime_type: snapshot.mimeType,
              data: snapshot.base64Data,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          diagnosis: {
            type: 'STRING',
            description:
              'Clear visual answer, structural diagnosis, or critique in Simplified Chinese.',
          },
          tracePaths: {
            type: 'ARRAY',
            description:
              'NEW additive SVG path overlays (answers, leader lines, auxiliary lines, redlines) aligned to canvas pixels. Never redraw existing user strokes.',
            items: {
              type: 'OBJECT',
              properties: {
                d: {
                  type: 'STRING',
                  description:
                    'Valid SVG path data string using absolute canvas pixel coordinates.',
                },
                stepLabel: {
                  type: 'STRING',
                  description: 'Concise Simplified Chinese label describing this trace step.',
                },
                color: {
                  type: 'STRING',
                  description: 'Optional hex stroke color such as #10b981 or #f43f5e.',
                },
                tier: {
                  type: 'INTEGER',
                  description: 'Optional Socratic cognitive tier (1=anchor, 2=skeleton, 3=solution).',
                },
                hint: {
                  type: 'STRING',
                  description: 'Optional concise Simplified Chinese Socratic guiding clue/question.',
                },
              },
              required: ['d', 'stepLabel'],
            },
          },
          traceLabels: {
            type: 'ARRAY',
            description:
              'Text annotations or direct answers placed at specific canvas coordinates and synchronized to playback steps.',
            items: {
              type: 'OBJECT',
              properties: {
                text: {
                  type: 'STRING',
                  description: 'Concise answer or part label (e.g. "2", "果蒂", "90°").',
                },
                x: {
                  type: 'NUMBER',
                  description: 'Absolute horizontal pixel coordinate within [0, width].',
                },
                y: {
                  type: 'NUMBER',
                  description: 'Absolute vertical pixel coordinate within [0, height].',
                },
                color: {
                  type: 'STRING',
                  description: 'Hex color string such as #10b981 or #ef4444.',
                },
                fontSize: {
                  type: 'NUMBER',
                  description: 'Font size in pixels (recommended 16..32).',
                },
                stepIndex: {
                  type: 'INTEGER',
                  description: 'Zero-based step index synchronizing label appearance.',
                },
                tier: {
                  type: 'INTEGER',
                  description: 'Optional Socratic cognitive tier (1=anchor, 2=skeleton, 3=solution).',
                },
                hint: {
                  type: 'STRING',
                  description: 'Optional concise Simplified Chinese Socratic guiding clue/question.',
                },
              },
              required: ['text', 'x', 'y', 'color', 'fontSize', 'stepIndex'],
            },
          },
        },
        required: ['diagnosis', 'tracePaths', 'traceLabels'],
      },
    },
  };
}

interface RawGeminiCandidatePart {
  readonly text?: unknown;
}

interface RawGeminiResponse {
  readonly promptFeedback?: {
    readonly blockReason?: string;
  };
  readonly candidates?: ReadonlyArray<{
    readonly finishReason?: string;
    readonly content?: {
      readonly parts?: ReadonlyArray<RawGeminiCandidatePart>;
    };
  }>;
}

export function parseAndValidateGeminiResponse(
  payload: unknown,
  mode: AnalysisMode,
  model: string,
  providerId: AiProviderId = 'gemini',
  providerLabel?: string,
): GeminiScanResult {
  const raw = payload as RawGeminiResponse | null;
  if (!raw || typeof raw !== 'object') {
    throw new GeminiApiError('INVALID_RESPONSE', 'Gemini 返回了空响应体');
  }

  if (raw.promptFeedback?.blockReason) {
    throw new GeminiApiError(
      'INVALID_RESPONSE',
      `请求被安全策略拦截（${raw.promptFeedback.blockReason}）`,
    );
  }

  const candidate = raw.candidates?.[0];
  if (!candidate) {
    throw new GeminiApiError('INVALID_RESPONSE', 'Gemini 未返回有效候选结果');
  }

  const rawText = candidate.content?.parts
    ?.map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();

  if (!rawText) {
    throw new GeminiApiError(
      'INVALID_RESPONSE',
      `模型未返回文本内容（结束原因: ${candidate.finishReason ?? '未知'}）`,
    );
  }

  return parseStructuredScanJson(rawText, providerId, mode, model, providerLabel);
}

export interface AnalyzeCanvasOptions {
  readonly providerId?: AiProviderId;
  readonly providerLabel?: string;
  readonly endpointBase?: string;
  readonly snapshot: GridSnapshotResult;
  readonly mode: AnalysisMode;
  readonly userPrompt?: string;
  readonly telemetryDigest?: string;
  readonly guidanceMode?: GuidanceMode;
  readonly apiKey?: string;
  readonly model?: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}

export async function analyzeCanvasWithGemini(
  options: AnalyzeCanvasOptions,
): Promise<GeminiScanResult> {
  const providerId = options.providerId ?? 'gemini';
  const baseUrl = (options.endpointBase ?? GEMINI_API_BASE_URL).replace(/\/+$/, '');
  const rawKey = options.apiKey !== undefined ? options.apiKey : loadStoredApiKey(providerId);
  const keyCheck = validateApiKeyForProvider(
    providerId,
    rawKey,
    baseUrl,
    'gemini-native',
  );
  if (!keyCheck.valid) {
    const code = !rawKey.trim() ? 'MISSING_API_KEY' : 'INVALID_API_KEY';
    throw new GeminiApiError(
      code,
      !rawKey.trim()
        ? '请先在右上角 API 设置中填入您的 Gemini API Key'
        : (keyCheck.error ?? 'Gemini API Key 格式无效'),
    );
  }

  const model =
    (options.model ?? loadStoredModel(providerId)).trim() || DEFAULT_GEMINI_MODEL;
  const officialGemini = isOfficialGeminiEndpoint(baseUrl);
  const endpoint = keyCheck.normalizedKey && officialGemini
    ? `${baseUrl}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(
        keyCheck.normalizedKey,
      )}`
    : `${baseUrl}/${encodeURIComponent(model)}:generateContent`;
  const body = buildGeminiRequestBody(
    options.snapshot,
    options.mode,
    options.userPrompt,
    options.telemetryDigest,
    options.guidanceMode,
  );

  const timeoutMs = options.timeoutMs ?? 45000;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      throw new GeminiApiError('ABORTED', '已取消本次 AI 扫描');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const fetchImpl = options.fetchFn ?? globalThis.fetch.bind(globalThis);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (keyCheck.normalizedKey) {
      headers['x-goog-api-key'] = keyCheck.normalizedKey;
    }

    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    let responseJson: unknown = null;
    try {
      responseJson = await response.json();
    } catch {
      responseJson = null;
    }

    if (!response.ok) {
      throw mapHttpFailureToAiError(
        response.status,
        response.statusText,
        responseJson,
        'gemini',
        model,
      );
    }

    return parseAndValidateGeminiResponse(
      responseJson,
      options.mode,
      model,
      providerId,
      options.providerLabel ?? 'Gemini',
    );
  } catch (error) {
    if (error instanceof AiClientError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      if (timedOut) {
        throw new GeminiApiError('TIMEOUT', 'AI 扫描请求超时，请检查网络连接后重试');
      }
      throw new GeminiApiError('ABORTED', '已取消本次 AI 扫描');
    }
    throw new GeminiApiError(
      'NETWORK_ERROR',
      '网络请求失败（可能由于离线、代理异常或浏览器 CORS 限制），请检查网络与 API Key 后重试',
      undefined,
      { cause: error },
    );
  } finally {
    globalThis.clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}
