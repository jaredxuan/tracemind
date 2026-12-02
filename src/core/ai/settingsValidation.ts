import { isLocalhostUrl, isPrivateOrLocalHost } from './providers.ts';
import { DEFAULT_DEEPSEEK_ENDPOINT, type AiProtocol, type AiProviderId } from './types.ts';

export interface ApiKeyValidationResult {
  readonly valid: boolean;
  readonly normalizedKey: string;
  readonly error?: string;
}

export interface EndpointValidationResult {
  readonly valid: boolean;
  readonly normalizedEndpoint: string;
  readonly error?: string;
}

const GEMINI_KEY_PATTERN = /^AIza[0-9A-Za-z_-]{30,50}$/;
const SK_KEY_PATTERN = /^sk-[0-9A-Za-z_-]{16,180}$/;

const OFFICIAL_SK_PROVIDER_HOSTS: Readonly<Record<string, string>> = {
  deepseek: 'deepseek.com',
  openai: 'api.openai.com',
  siliconflow: 'siliconflow.cn',
  openrouter: 'openrouter.ai',
  moonshot: 'moonshot.cn',
  qwen: 'aliyuncs.com',
};

export function normalizeChatCompletionsEndpoint(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return DEFAULT_DEEPSEEK_ENDPOINT;
  }
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

export function validateEndpointUrl(
  rawUrl: string,
  protocol: AiProtocol = 'openai-compatible',
): EndpointValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedEndpoint: '',
      error: '请输入接口请求地址（Endpoint URL）',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedEndpoint: trimmed,
      error: '请求地址格式无效，请填写完整的 http(s):// URL',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedEndpoint: trimmed,
      error: '请求地址必须使用 https:// 或 http:// 协议',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedEndpoint: trimmed,
      error: '处于安全原因，端点地址不允许内嵌用户名或密码',
    };
  }

  if (protocol === 'gemini-native' && (parsed.search || parsed.hash)) {
    return {
      valid: false,
      normalizedEndpoint: trimmed,
      error: 'Gemini 基础端点不能包含查询参数（?key=）或片段，请使用独立 Key 输入框',
    };
  }

  // Enforce HTTPS for non-local / non-private LAN endpoints to protect Bearer/header keys in transit
  if (parsed.protocol === 'http:' && !isPrivateOrLocalHost(parsed.hostname)) {
    return {
      valid: false,
      normalizedEndpoint: trimmed,
      error: '出于 API Key 传输安全，公网服务地址必须使用 https://（仅 localhost / 局域网允许 http://）',
    };
  }

  const normalized =
    protocol === 'openai-compatible'
      ? normalizeChatCompletionsEndpoint(parsed.toString())
      : parsed.toString().replace(/\/+$/, '');

  return {
    valid: true,
    normalizedEndpoint: normalized,
  };
}

export function isOfficialDeepSeekEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    return parsed.hostname.toLowerCase().endsWith('deepseek.com');
  } catch {
    return endpoint.toLowerCase().includes('deepseek.com');
  }
}

export function isOfficialGeminiEndpoint(endpoint: string): boolean {
  if (!endpoint.trim()) return true;
  try {
    const parsed = new URL(endpoint);
    return parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com';
  } catch {
    return endpoint.toLowerCase().includes('generativelanguage.googleapis.com');
  }
}

export function isOfficialProviderEndpoint(
  providerId: AiProviderId,
  endpoint: string,
): boolean {
  const expectedDomain = OFFICIAL_SK_PROVIDER_HOSTS[providerId];
  if (!expectedDomain) {
    return false;
  }
  if (!endpoint.trim()) {
    return true;
  }
  try {
    const host = new URL(endpoint).hostname.toLowerCase();
    return host === expectedDomain || host.endsWith(`.${expectedDomain}`);
  } catch {
    return endpoint.toLowerCase().includes(expectedDomain);
  }
}

export function validateGeminiApiKey(rawKey: string): ApiKeyValidationResult {
  const normalizedKey = rawKey.trim();
  if (!normalizedKey) {
    return { valid: false, normalizedKey: '', error: '请输入 Gemini API Key' };
  }
  if (/\s/.test(normalizedKey)) {
    return { valid: false, normalizedKey, error: 'API Key 不能包含空格或换行符' };
  }
  if (!GEMINI_KEY_PATTERN.test(normalizedKey)) {
    return {
      valid: false,
      normalizedKey,
      error: 'API Key 格式无效：Google Gemini Key 应以 "AIza" 开头且长度约 39 个字符',
    };
  }
  return { valid: true, normalizedKey };
}

export function validateOpenAiCompatibleKey(
  rawKey: string,
  endpoint = DEFAULT_DEEPSEEK_ENDPOINT,
  providerId: AiProviderId = 'deepseek',
): ApiKeyValidationResult {
  const normalizedKey = rawKey.trim();
  const isOptionalKey = providerId === 'ollama' || isLocalhostUrl(endpoint);

  if (!normalizedKey) {
    if (isOptionalKey) {
      return { valid: true, normalizedKey: '' };
    }
    return { valid: false, normalizedKey: '', error: '请输入 API Key' };
  }

  if (/\s/.test(normalizedKey)) {
    return { valid: false, normalizedKey, error: 'API Key 不能包含空格或换行符' };
  }

  const requireSkPrefix =
    isOfficialDeepSeekEndpoint(endpoint) ||
    isOfficialProviderEndpoint(providerId, endpoint);

  if (requireSkPrefix) {
    if (!SK_KEY_PATTERN.test(normalizedKey)) {
      return {
        valid: false,
        normalizedKey,
        error: 'API Key 格式无效：应以 "sk-" 开头（至少 19 个字符）',
      };
    }
    return { valid: true, normalizedKey };
  }

  // Zhipu GLM (`id.secret`), custom proxy relays, or local providers may use arbitrary tokens
  if (normalizedKey.length < 8) {
    return {
      valid: false,
      normalizedKey,
      error: 'API Key 长度过短（至少 8 个字符）',
    };
  }

  return { valid: true, normalizedKey };
}

export function validateEndpointSpecificApiKey(params: {
  readonly provider: AiProviderId;
  readonly rawKey: string;
  readonly endpoint: string;
  readonly protocol: AiProtocol;
}): ApiKeyValidationResult {
  if (params.protocol === 'gemini-native') {
    if (isOfficialGeminiEndpoint(params.endpoint)) {
      return validateGeminiApiKey(params.rawKey);
    }
    // Custom Gemini proxy / relay endpoints may use non-AIza tokens or optional local/LAN auth
    const trimmed = params.rawKey.trim();
    if (!trimmed && isLocalhostUrl(params.endpoint)) {
      return { valid: true, normalizedKey: '' };
    }
    if (!trimmed) {
      return { valid: false, normalizedKey: '', error: '请输入 API Key' };
    }
    if (/\s/.test(trimmed)) {
      return { valid: false, normalizedKey: trimmed, error: 'API Key 不能包含空格或换行符' };
    }
    if (trimmed.length < 8) {
      return { valid: false, normalizedKey: trimmed, error: 'API Key 长度过短（至少 8 个字符）' };
    }
    return { valid: true, normalizedKey: trimmed };
  }
  return validateOpenAiCompatibleKey(
    params.rawKey,
    params.endpoint,
    params.provider,
  );
}
