import type { GridSnapshotResult } from '../vision/gridSnapshot.ts';
import {
  buildFollowUpInstructionAddendum,
  buildNormalizedConversationHistory,
  formatFollowUpContextSeedMessage,
} from './followUpContext.ts';
import { buildUnifiedScanInstruction } from './prompts.ts';
import {
  mapHttpFailureToAiError,
  parseStructuredScanJson,
  type ContentBounds,
} from './responseParser.ts';
import {
  loadProviderConfig,
  loadStoredApiKey,
  loadStoredModel,
  validateApiKeyForProvider,
  validateEndpointUrl,
} from './settings.ts';
import {
  AiClientError,
  DEFAULT_GEMINI_MODEL,
  GeminiApiError,
  type AiFollowUpContext,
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
  guidanceMode?: GuidanceMode,
  strokeAnchorContext?: string,
  hasReferenceImages?: boolean,
  isFollowUp?: boolean,
): string {
  const base = buildUnifiedScanInstruction({
    mode,
    width,
    height,
    userPrompt,
    strokeAnchorContext,
    guidanceMode,
    hasReferenceImages,
    isVisionInput: true,
  });
  if (!isFollowUp) {
    return base;
  }
  return `${base}\n\n${buildFollowUpInstructionAddendum(true)}`;
}

export function buildGeminiRequestBody(
  snapshot: GridSnapshotResult,
  mode: AnalysisMode,
  userPrompt?: string,
  guidanceMode?: GuidanceMode,
  strokeAnchorContext?: string,
  hasReferenceImages?: boolean,
  followUpContext?: AiFollowUpContext,
): Record<string, unknown> {
  const baseInstruction = buildAnalysisPrompt(
    mode,
    snapshot.width,
    snapshot.height,
    userPrompt,
    guidanceMode,
    strokeAnchorContext,
    hasReferenceImages,
    Boolean(followUpContext),
  );

  const contents = followUpContext
    ? [
        ...buildNormalizedConversationHistory(
          followUpContext,
          `${baseInstruction}\n\n${formatFollowUpContextSeedMessage(followUpContext)}`,
        ).map((msg) => ({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.text }],
        })),
        {
          role: 'user',
          parts: [
            {
              text: `请结合最新画板图像与以上历史解析继续回答追问并严格输出 JSON：${followUpContext.question || userPrompt?.trim() || ''}`,
            },
            {
              inline_data: {
                mime_type: snapshot.mimeType,
                data: snapshot.base64Data,
              },
            },
          ],
        },
      ]
    : [
        {
          role: 'user',
          parts: [
            {
              text: baseInstruction,
            },
            {
              inline_data: {
                mime_type: snapshot.mimeType,
                data: snapshot.base64Data,
              },
            },
          ],
        },
      ];

  return {
    contents,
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
          traceAnchors: {
            type: 'ARRAY',
            description:
              'Primary numbered callout markers (① ② ③) anchored onto canvas keypoints/regions, paired with step explanations.',
            items: {
              type: 'OBJECT',
              properties: {
                number: {
                  type: 'INTEGER',
                  description: 'Sequential callout number starting at 1.',
                },
                x: {
                  type: 'NUMBER',
                  description: 'Absolute horizontal pixel coordinate within [0, width].',
                },
                y: {
                  type: 'NUMBER',
                  description: 'Absolute vertical pixel coordinate within [0, height].',
                },
                radius: {
                  type: 'NUMBER',
                  description: 'Highlight focus region radius in px (recommended 24..72).',
                },
                title: {
                  type: 'STRING',
                  description: 'Concise Simplified Chinese heading for this step.',
                },
                detail: {
                  type: 'STRING',
                  description: 'Clear step-by-step explanation in Simplified Chinese.',
                },
                color: {
                  type: 'STRING',
                  description: 'Optional hex accent color.',
                },
                stepIndex: {
                  type: 'INTEGER',
                  description: 'Zero-based step index linking card and marker.',
                },
                tier: {
                  type: 'INTEGER',
                  description: 'Optional Socratic tier (1=anchor, 2=skeleton, 3=solution).',
                },
                hint: {
                  type: 'STRING',
                  description: 'Optional Simplified Chinese guiding question.',
                },
              },
              required: ['number', 'x', 'y', 'title', 'detail', 'stepIndex'],
            },
          },
          tracePaths: {
            type: 'ARRAY',
            description:
              'Optional 0-3 crisp straight vector construction lines (M x1 y1 L x2 y2) aligned to canvas pixels. Avoid crooked freehand paths.',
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
                  description: 'Optional Socratic tier (1=anchor, 2=skeleton, 3=solution).',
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
                  description: 'Optional Socratic tier (1=anchor, 2=skeleton, 3=solution).',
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
        required: ['diagnosis', 'traceAnchors', 'tracePaths', 'traceLabels'],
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
  canvasSize?: {
    readonly canvasWidth?: number;
    readonly canvasHeight?: number;
    readonly contentBounds?: ContentBounds | undefined;
    readonly allowEmptyOverlays?: boolean;
  },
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

  return parseStructuredScanJson(rawText, providerId, mode, model, providerLabel, canvasSize);
}

export interface AnalyzeCanvasOptions {
  readonly providerId?: AiProviderId;
  readonly providerLabel?: string;
  readonly endpointBase?: string;
  readonly snapshot: GridSnapshotResult;
  readonly mode: AnalysisMode;
  readonly userPrompt?: string;
  readonly strokeAnchorContext?: string;
  readonly hasReferenceImages?: boolean;
  readonly contentBounds?: ContentBounds | undefined;
  readonly guidanceMode?: GuidanceMode;
  readonly followUpContext?: AiFollowUpContext;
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
  const cfg = loadProviderConfig(providerId);
  const rawBaseUrl = (options.endpointBase ?? cfg.endpoint ?? GEMINI_API_BASE_URL).replace(
    /\/+$/,
    '',
  );
  const endpointCheck = validateEndpointUrl(rawBaseUrl, 'gemini-native');
  if (!endpointCheck.valid) {
    throw new GeminiApiError(
      'INVALID_ENDPOINT',
      endpointCheck.error ?? 'Gemini 请求地址格式无效',
    );
  }
  const baseUrl = endpointCheck.normalizedEndpoint;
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
  const endpoint = `${baseUrl}/${encodeURIComponent(model)}:generateContent`;
  const body = buildGeminiRequestBody(
    options.snapshot,
    options.mode,
    options.userPrompt,
    options.guidanceMode,
    options.strokeAnchorContext,
    options.hasReferenceImages,
    options.followUpContext,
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
      {
        canvasWidth: options.snapshot.width,
        canvasHeight: options.snapshot.height,
        ...(options.contentBounds ? { contentBounds: options.contentBounds } : {}),
        ...(options.followUpContext ? { allowEmptyOverlays: true } : {}),
      },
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
