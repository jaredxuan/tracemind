import type { GridSnapshotResult } from '../vision/gridSnapshot.ts';
import type { CanvasGeometrySummary } from '../vision/strokeSummary.ts';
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
  isOfficialDeepSeekEndpoint,
  loadProviderConfig,
  resolveProviderDescriptor,
  validateEndpointUrl,
  validateOpenAiCompatibleKey,
} from './settings.ts';
import {
  AiClientError,
  DEFAULT_DEEPSEEK_ENDPOINT,
  DEFAULT_DEEPSEEK_MODEL,
  type AiFollowUpContext,
  type AiProviderId,
  type AiScanResult,
  type AnalysisMode,
  type GuidanceMode,
} from './types.ts';

export function buildDeepSeekPrompts(
  summary: CanvasGeometrySummary,
  mode: AnalysisMode,
  guidanceMode?: GuidanceMode,
  strokeAnchorContext?: string,
  isFollowUp?: boolean,
): { readonly systemPrompt: string; readonly userPrompt: string } {
  const baseInstruction = buildUnifiedScanInstruction({
    mode,
    width: summary.width,
    height: summary.height,
    userPrompt: summary.userPrompt,
    strokeAnchorContext,
    isVisionInput: false,
    guidanceMode,
  });

  const systemPrompt = [
    baseInstruction,
    ...(isFollowUp ? [buildFollowUpInstructionAddendum(false)] : []),
    'Output strictly valid JSON only, with no markdown code fences or commentary outside the JSON object.',
  ].join('\n\n');

  const userPrompt = [
    'Analyze the user drawing described by the local stroke geometry digest below and output strict JSON with diagnosis, traceAnchors (2 to 6 numbered callouts with x, y, radius, title, detail, stepIndex, tier, hint), optional straight tracePaths, and traceLabels.',
    '',
    summary.promptText,
  ].join('\n');

  return { systemPrompt, userPrompt };
}

function shouldIncludeJsonObjectFormat(
  endpoint?: string,
  model?: string,
  omitResponseFormat?: boolean,
): boolean {
  if (omitResponseFormat) {
    return false;
  }
  const modelLower = (model ?? '').toLowerCase();
  // GLM-4V & Anthropic Claude relays commonly reject OpenAI `response_format: json_object`
  if (/glm-4v|claude/.test(modelLower)) {
    return false;
  }
  const endpointLower = (endpoint ?? '').toLowerCase();
  if (endpointLower.includes('open.bigmodel.cn')) {
    return false;
  }
  return (
    !endpoint ||
    isOfficialDeepSeekEndpoint(endpoint) ||
    endpointLower.includes('api.openai.com') ||
    endpointLower.includes('siliconflow.cn') ||
    endpointLower.includes('openrouter.ai') ||
    endpointLower.includes('moonshot.cn') ||
    endpointLower.includes('dashscope.aliyuncs.com')
  );
}

function isUnsupportedJsonResponseFormatError(
  status: number,
  responseJson: unknown,
): boolean {
  if (status !== 400 && status !== 422) {
    return false;
  }
  const serialized = responseJson ? JSON.stringify(responseJson).toLowerCase() : '';
  return (
    serialized.includes('response_format') ||
    serialized.includes('json_object') ||
    serialized.includes('structured')
  );
}

function buildOpenAiHistoryMessages(
  followUpContext: AiFollowUpContext | undefined,
): Array<{ readonly role: string; readonly content: string }> {
  if (!followUpContext) {
    return [];
  }
  return buildNormalizedConversationHistory(
    followUpContext,
    formatFollowUpContextSeedMessage(followUpContext),
  ).map((msg) => ({
    role: msg.role,
    content: msg.text,
  }));
}

export function buildOpenAiCompatibleRequestBody(options: {
  readonly summary?: CanvasGeometrySummary;
  readonly snapshot?: GridSnapshotResult;
  readonly supportsVision?: boolean;
  readonly hasReferenceImages?: boolean;
  readonly userPrompt?: string;
  readonly strokeAnchorContext?: string;
  readonly guidanceMode?: GuidanceMode;
  readonly followUpContext?: AiFollowUpContext;
  readonly mode: AnalysisMode;
  readonly model: string;
  readonly endpoint?: string;
  readonly omitResponseFormat?: boolean;
}): Record<string, unknown> {
  const useVision = Boolean(options.supportsVision && options.snapshot);
  const includeJsonObjectFormat = shouldIncludeJsonObjectFormat(
    options.endpoint,
    options.model,
    options.omitResponseFormat,
  );
  const historyMessages = buildOpenAiHistoryMessages(options.followUpContext);

  if (useVision && options.snapshot) {
    const baseInstruction = buildUnifiedScanInstruction({
      mode: options.mode,
      width: options.snapshot.width,
      height: options.snapshot.height,
      userPrompt: options.userPrompt,
      strokeAnchorContext: options.strokeAnchorContext,
      isVisionInput: true,
      hasReferenceImages: options.hasReferenceImages,
      guidanceMode: options.guidanceMode,
    });
    const fullInstruction = options.followUpContext
      ? `${baseInstruction}\n\n${buildFollowUpInstructionAddendum(true)}`
      : baseInstruction;

    const finalUserText = options.followUpContext
      ? `请结合最新画板图像与以上上下文，回答用户追问并严格输出有效 JSON（包含 diagnosis、traceAnchors、tracePaths、traceLabels 字段，勿输出 Markdown 解释前缀）：${
          options.followUpContext.question || options.userPrompt?.trim() || ''
        }`
      : options.userPrompt?.trim()
        ? `请结合画板图像与提示词完成分析并严格输出有效 JSON（包含 diagnosis、traceAnchors、tracePaths、traceLabels 字段）：${options.userPrompt.trim()}`
        : '请分析这张带有 10×10 标尺坐标网格的画板图像，并严格输出有效 JSON（包含 diagnosis、traceAnchors、tracePaths、traceLabels 字段）。';

    return {
      model: options.model,
      temperature: 0.2,
      ...(includeJsonObjectFormat ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        {
          role: 'system',
          content: `${fullInstruction}\n\nOutput strictly valid JSON only, with no markdown code fences or commentary outside the JSON object.`,
        },
        ...historyMessages,
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: finalUserText,
            },
            {
              type: 'image_url',
              image_url: {
                url: options.snapshot.dataUrl,
              },
            },
          ],
        },
      ],
    };
  }

  if (!options.summary) {
    throw new AiClientError(
      'BAD_REQUEST',
      '纯文本推理模式缺少画布几何特征摘要',
      'deepseek',
    );
  }

  const { systemPrompt, userPrompt } = buildDeepSeekPrompts(
    options.summary,
    options.mode,
    options.guidanceMode,
    options.strokeAnchorContext,
    Boolean(options.followUpContext),
  );

  const finalUserPrompt = options.followUpContext
    ? [
        `请继续围绕以上分析回答用户的追问（并附带最新画布几何摘要），严格输出 JSON：${
          options.followUpContext.question || options.userPrompt?.trim() || ''
        }`,
        '',
        options.summary.promptText,
      ].join('\n')
    : userPrompt;

  return {
    model: options.model,
    temperature: 0.2,
    ...(includeJsonObjectFormat ? { response_format: { type: 'json_object' } } : {}),
    messages: [
      { role: 'system', content: systemPrompt },
      ...historyMessages,
      { role: 'user', content: finalUserPrompt },
    ],
  };
}

interface RawOpenAiChatResponse {
  readonly choices?: ReadonlyArray<{
    readonly finish_reason?: string;
    readonly message?: {
      readonly content?:
        | string
        | ReadonlyArray<{ readonly type?: string; readonly text?: string }>
        | null;
    };
  }>;
}

function extractOpenAiMessageText(payload: RawOpenAiChatResponse | null): string {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
  }
  return '';
}

export interface AnalyzeCanvasWithOpenAiOptions {
  readonly providerId?: AiProviderId;
  readonly providerLabel?: string;
  readonly summary?: CanvasGeometrySummary;
  readonly snapshot?: GridSnapshotResult;
  readonly supportsVision?: boolean;
  readonly hasReferenceImages?: boolean;
  readonly contentBounds?: ContentBounds | undefined;
  readonly userPrompt?: string;
  readonly strokeAnchorContext?: string;
  readonly guidanceMode?: GuidanceMode;
  readonly followUpContext?: AiFollowUpContext;
  readonly mode: AnalysisMode;
  readonly apiKey?: string;
  readonly endpoint?: string;
  readonly model?: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}

export async function analyzeCanvasWithOpenAiCompatible(
  options: AnalyzeCanvasWithOpenAiOptions,
): Promise<AiScanResult> {
  const providerId = options.providerId ?? 'deepseek';
  const descriptor = resolveProviderDescriptor(providerId);
  const cfg = loadProviderConfig(providerId);
  const providerLabel = options.providerLabel ?? descriptor.shortName;

  const rawEndpoint =
    options.endpoint ?? cfg.endpoint ?? descriptor.defaultEndpoint ?? DEFAULT_DEEPSEEK_ENDPOINT;
  const endpointCheck = validateEndpointUrl(rawEndpoint, 'openai-compatible');
  if (!endpointCheck.valid) {
    throw new AiClientError(
      'INVALID_ENDPOINT',
      endpointCheck.error ?? '请求地址格式无效',
      providerId,
    );
  }
  const endpoint = endpointCheck.normalizedEndpoint;

  const rawKey = options.apiKey !== undefined ? options.apiKey : cfg.apiKey;
  const keyCheck = validateOpenAiCompatibleKey(rawKey, endpoint, providerId);
  if (!keyCheck.valid) {
    const code = !rawKey.trim() ? 'MISSING_API_KEY' : 'INVALID_API_KEY';
    throw new AiClientError(
      code,
      !rawKey.trim()
        ? `请先在 API 设置中填入 ${descriptor.name} 的 API Key`
        : (keyCheck.error ?? 'API Key 格式无效'),
      providerId,
    );
  }

  const model =
    (options.model ?? cfg.model).trim() ||
    descriptor.defaultModel ||
    DEFAULT_DEEPSEEK_MODEL;
  const supportsVision = options.supportsVision ?? cfg.supportsVision;

  const buildRequestPayload = (omitResponseFormat: boolean) =>
    buildOpenAiCompatibleRequestBody({
      ...(options.summary ? { summary: options.summary } : {}),
      ...(options.snapshot ? { snapshot: options.snapshot } : {}),
      supportsVision,
      ...(options.hasReferenceImages !== undefined
        ? { hasReferenceImages: options.hasReferenceImages }
        : {}),
      ...(options.userPrompt !== undefined ? { userPrompt: options.userPrompt } : {}),
      ...(options.strokeAnchorContext !== undefined
        ? { strokeAnchorContext: options.strokeAnchorContext }
        : {}),
      ...(options.guidanceMode !== undefined ? { guidanceMode: options.guidanceMode } : {}),
      ...(options.followUpContext ? { followUpContext: options.followUpContext } : {}),
      mode: options.mode,
      model,
      endpoint,
      omitResponseFormat,
    });

  const timeoutMs = options.timeoutMs ?? 45000;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      throw new AiClientError('ABORTED', '已取消本次 AI 扫描', providerId);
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
      headers.Authorization = `Bearer ${keyCheck.normalizedKey}`;
    }

    const postBody = async (payload: Record<string, unknown>) => {
      const resp = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      let json: unknown = null;
      try {
        json = await resp.json();
      } catch {
        json = null;
      }
      return { resp, json };
    };

    const initialPayload = buildRequestPayload(false);
    let { resp: response, json: responseJson } = await postBody(initialPayload);

    // Lossless fallback for relays/models that reject `response_format: { type: 'json_object' }`
    if (
      !response.ok &&
      Boolean(initialPayload.response_format) &&
      isUnsupportedJsonResponseFormatError(response.status, responseJson)
    ) {
      ({ resp: response, json: responseJson } = await postBody(buildRequestPayload(true)));
    }

    if (!response.ok) {
      throw mapHttpFailureToAiError(
        response.status,
        response.statusText,
        responseJson,
        providerId,
        model,
      );
    }

    const parsedPayload = responseJson as RawOpenAiChatResponse | null;
    const content = extractOpenAiMessageText(parsedPayload);
    if (!content) {
      throw new AiClientError(
        'INVALID_RESPONSE',
        `${descriptor.shortName} 未返回有效文本内容（finish_reason: ${
          parsedPayload?.choices?.[0]?.finish_reason ?? '未知'
        }）`,
        providerId,
      );
    }

    const targetW = options.snapshot?.width ?? options.summary?.width;
    const targetH = options.snapshot?.height ?? options.summary?.height;
    const parseOptions = {
      ...(targetW && targetH ? { canvasWidth: targetW, canvasHeight: targetH } : {}),
      ...(options.contentBounds ? { contentBounds: options.contentBounds } : {}),
      ...(options.followUpContext ? { allowEmptyOverlays: true } : {}),
    };
    return parseStructuredScanJson(
      content,
      providerId,
      options.mode,
      model,
      providerLabel,
      Object.keys(parseOptions).length > 0 ? parseOptions : undefined,
    );
  } catch (error) {
    if (error instanceof AiClientError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      if (timedOut) {
        throw new AiClientError(
          'TIMEOUT',
          'AI 扫描请求超时，请检查网络连接后重试',
          providerId,
        );
      }
      throw new AiClientError('ABORTED', '已取消本次 AI 扫描', providerId);
    }
    throw new AiClientError(
      'NETWORK_ERROR',
      '网络请求失败（可能由于离线、代理异常、端点不可达或 CORS 限制），请检查端点地址与网络后重试',
      providerId,
      undefined,
      { cause: error },
    );
  } finally {
    globalThis.clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}
