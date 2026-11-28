import { GEMINI_API_BASE_URL } from './geminiClient.ts';
import { mapHttpFailureToAiError } from './responseParser.ts';
import {
  isOfficialGeminiEndpoint,
  listAllProviders,
  validateApiKeyForProvider,
  validateEndpointUrl,
} from './settings.ts';
import {
  AiClientError,
  type AiProtocol,
  type AiProviderId,
} from './types.ts';

export interface TestAiConnectionOptions {
  readonly providerId: AiProviderId;
  readonly protocol?: AiProtocol;
  readonly endpoint?: string;
  readonly apiKey: string;
  readonly model?: string;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}

export interface TestAiConnectionResult {
  readonly ok: true;
  readonly latencyMs: number;
  readonly model: string;
  readonly endpoint: string;
  readonly message: string;
}

/**
 * Performs a lightweight minimal-token probe against the configured AI endpoint
 * to verify URL reachability, API Key authorization, and model availability.
 */
export async function testAiProviderConnection(
  options: TestAiConnectionOptions,
): Promise<TestAiConnectionResult> {
  const knownDescriptor = listAllProviders().find((p) => p.id === options.providerId);
  const protocol = options.protocol ?? knownDescriptor?.protocol ?? 'openai-compatible';
  const rawEndpoint =
    options.endpoint?.trim() ||
    knownDescriptor?.defaultEndpoint ||
    (protocol === 'gemini-native' ? GEMINI_API_BASE_URL : '');

  const urlCheck = validateEndpointUrl(rawEndpoint, protocol);
  if (!urlCheck.valid) {
    throw new AiClientError(
      'INVALID_ENDPOINT',
      urlCheck.error ?? '请求地址格式无效',
      options.providerId,
    );
  }
  const normalizedEndpoint = urlCheck.normalizedEndpoint;

  const keyCheck = validateApiKeyForProvider(
    options.providerId,
    options.apiKey,
    normalizedEndpoint,
    protocol,
  );
  if (!keyCheck.valid) {
    throw new AiClientError(
      !options.apiKey.trim() ? 'MISSING_API_KEY' : 'INVALID_API_KEY',
      keyCheck.error ?? 'API Key 格式无效',
      options.providerId,
    );
  }

  const model = (options.model ?? '').trim() || knownDescriptor?.defaultModel || '';
  if (!model) {
    throw new AiClientError(
      'BAD_REQUEST',
      '请先输入要测试的模型名称（Model ID）',
      options.providerId,
    );
  }

  const timeoutMs = options.timeoutMs ?? 15000;
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const fetchImpl = options.fetchFn ?? globalThis.fetch.bind(globalThis);
  const startedAt = Date.now();

  try {
    let targetUrl: string;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    let requestBody: Record<string, unknown>;

    if (protocol === 'gemini-native') {
      const baseUrl = normalizedEndpoint.replace(/\/+$/, '');
      const officialGemini = isOfficialGeminiEndpoint(baseUrl);
      targetUrl =
        keyCheck.normalizedKey && officialGemini
          ? `${baseUrl}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(
              keyCheck.normalizedKey,
            )}`
          : `${baseUrl}/${encodeURIComponent(model)}:generateContent`;
      if (keyCheck.normalizedKey) {
        headers['x-goog-api-key'] = keyCheck.normalizedKey;
      }
      requestBody = {
        contents: [{ role: 'user', parts: [{ text: 'Ping. Reply with OK.' }] }],
        generationConfig: {
          maxOutputTokens: 8,
          temperature: 0,
        },
      };
    } else {
      targetUrl = normalizedEndpoint;
      if (keyCheck.normalizedKey) {
        headers.Authorization = `Bearer ${keyCheck.normalizedKey}`;
      }
      requestBody = {
        model,
        messages: [{ role: 'user', content: 'Ping. Reply with OK.' }],
        max_tokens: 8,
        temperature: 0,
      };
    }

    const response = await fetchImpl(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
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
        options.providerId,
        model,
      );
    }

    const record = responseJson as Record<string, unknown> | null;
    const hasExpectedShape =
      protocol === 'gemini-native'
        ? Array.isArray(record?.candidates)
        : Array.isArray(record?.choices);

    if (!hasExpectedShape) {
      throw new AiClientError(
        'INVALID_RESPONSE',
        `端点返回成功（HTTP ${response.status}），但响应体不符合预期协议结构`,
        options.providerId,
      );
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      ok: true,
      latencyMs,
      model,
      endpoint: normalizedEndpoint,
      message: `连接成功 · ${model} (${latencyMs} ms)`,
    };
  } catch (error) {
    if (error instanceof AiClientError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === 'AbortError' && timedOut) {
      throw new AiClientError(
        'TIMEOUT',
        '连通性测试超时（15 秒），请检查网络或代理设置',
        options.providerId,
      );
    }
    throw new AiClientError(
      'NETWORK_ERROR',
      '网络不可达或存在浏览器 CORS 跨域限制，请检查 Base URL 与网络连通性',
      options.providerId,
      undefined,
      { cause: error },
    );
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}
