import {
  BUILTIN_PROVIDERS,
  createCustomProviderDescriptor,
  getBuiltinProvider,
  isLocalhostUrl,
} from './providers.ts';
import {
  AiClientError,
  DEFAULT_AI_PROVIDER,
  DEFAULT_DEEPSEEK_ENDPOINT,
  DEFAULT_DEEPSEEK_MODEL,
  DEFAULT_GEMINI_MODEL,
  type AiProtocol,
  type AiProviderDescriptor,
  type AiProviderId,
} from './types.ts';

export const AI_PROVIDER_STORAGE_KEY = 'tracemind.ai.provider';
export const AI_PROVIDER_PROFILES_STORAGE_KEY = 'tracemind.ai.profiles.v2';
export const AI_CUSTOM_PROVIDERS_STORAGE_KEY = 'tracemind.ai.customProviders.v1';
export const AI_KEY_REMEMBER_STORAGE_KEY = 'tracemind.ai.rememberKeys.v1';

// Legacy v1 keys retained for seamless backwards compatibility
export const GEMINI_API_KEY_STORAGE_KEY = 'tracemind.gemini.apiKey';
export const GEMINI_MODEL_STORAGE_KEY = 'tracemind.gemini.model';
export const DEEPSEEK_API_KEY_STORAGE_KEY = 'tracemind.deepseek.apiKey';
export const DEEPSEEK_MODEL_STORAGE_KEY = 'tracemind.deepseek.model';
export const DEEPSEEK_ENDPOINT_STORAGE_KEY = 'tracemind.deepseek.endpoint';
export const DEEPSEEK_VISION_STORAGE_KEY = 'tracemind.deepseek.supportsVision';

export interface StoredProviderProfile {
  readonly apiKey: string;
  readonly endpoint: string;
  readonly model: string;
  readonly supportsVision: boolean;
}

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

function safeGetItem(key: string): string {
  try {
    return globalThis.localStorage?.getItem(key)?.trim() ?? '';
  } catch {
    return '';
  }
}

function safeSetItem(key: string, value: string, provider: AiProviderId = 'gemini'): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch (error) {
    throw new AiClientError(
      'BAD_REQUEST',
      '无法将设置写入浏览器 localStorage',
      provider,
      undefined,
      { cause: error },
    );
  }
}

function safeRemoveItem(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Ignore restricted storage contexts
  }
  try {
    globalThis.sessionStorage?.removeItem(key);
  } catch {
    // Ignore restricted storage contexts
  }
}

const SESSION_KEY_PREFIX = 'tracemind.ai.sessionKey.';

function collectAllSessionKeyStorageNames(): string[] {
  const names = new Set<string>();
  for (const builtin of BUILTIN_PROVIDERS) {
    names.add(`${SESSION_KEY_PREFIX}${builtin.id}`);
  }
  for (const custom of loadCustomProviders()) {
    names.add(`${SESSION_KEY_PREFIX}${custom.id}`);
  }
  for (const id of Object.keys(loadAllStoredProfiles())) {
    names.add(`${SESSION_KEY_PREFIX}${id}`);
  }
  for (const store of [globalThis.sessionStorage, globalThis.localStorage]) {
    if (!store) continue;
    try {
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && key.startsWith(SESSION_KEY_PREFIX)) {
          names.add(key);
        }
      }
    } catch {
      // Ignore restricted storage iteration
    }
  }
  return Array.from(names);
}

export function loadRememberApiKeysPref(): boolean {
  return safeGetItem(AI_KEY_REMEMBER_STORAGE_KEY) === 'true';
}

export function saveRememberApiKeysPref(remember: boolean): boolean {
  safeSetItem(AI_KEY_REMEMBER_STORAGE_KEY, remember ? 'true' : 'false');
  const profiles = loadAllStoredProfiles();

  if (!remember) {
    for (const [providerId, prof] of Object.entries(profiles)) {
      if (prof.apiKey && typeof globalThis.sessionStorage !== 'undefined') {
        try {
          globalThis.sessionStorage.setItem(`${SESSION_KEY_PREFIX}${providerId}`, prof.apiKey);
        } catch {
          // Ignore session quota error
        }
      }
      profiles[providerId] = { ...prof, apiKey: '' };
    }
    safeSetItem(AI_PROVIDER_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
    for (const storageKey of collectAllSessionKeyStorageNames()) {
      try {
        globalThis.localStorage?.removeItem(storageKey);
      } catch {
        // Ignore restricted storage contexts
      }
    }
    safeRemoveLegacyLocalKeysOnly();
    return false;
  }

  // Promote existing session keys into persisted local profiles when user opts in
  for (const provider of listAllProviders()) {
    const sessKey = readSecretKey(`${SESSION_KEY_PREFIX}${provider.id}`);
    if (!sessKey) continue;
    try {
      globalThis.localStorage?.setItem(`${SESSION_KEY_PREFIX}${provider.id}`, sessKey);
    } catch {
      // Ignore quota error
    }
    if (provider.id === 'gemini') {
      safeSetItem(GEMINI_API_KEY_STORAGE_KEY, sessKey, 'gemini');
    } else if (provider.id === 'deepseek') {
      safeSetItem(DEEPSEEK_API_KEY_STORAGE_KEY, sessKey, 'deepseek');
    }
    const existing = profiles[provider.id];
    profiles[provider.id] = {
      apiKey: sessKey,
      endpoint: existing?.endpoint ?? provider.defaultEndpoint,
      model: existing?.model ?? provider.defaultModel,
      supportsVision: existing?.supportsVision ?? provider.defaultSupportsVision,
    };
  }
  safeSetItem(AI_PROVIDER_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
  return true;
}

function safeRemoveLegacyLocalKeysOnly(): void {
  try {
    globalThis.localStorage?.removeItem(GEMINI_API_KEY_STORAGE_KEY);
    globalThis.localStorage?.removeItem(DEEPSEEK_API_KEY_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function readSecretKey(storageKey: string): string {
  try {
    const sessVal = globalThis.sessionStorage?.getItem(storageKey)?.trim();
    if (sessVal) return sessVal;
  } catch {
    // Ignore
  }
  return safeGetItem(storageKey);
}

function writeSecretKey(
  storageKey: string,
  value: string,
  provider: AiProviderId = 'gemini',
): void {
  if (!value) {
    safeRemoveItem(storageKey);
    return;
  }
  const persistToLocal =
    loadRememberApiKeysPref() || typeof globalThis.sessionStorage === 'undefined';
  if (persistToLocal) {
    safeSetItem(storageKey, value, provider);
    try {
      globalThis.sessionStorage?.setItem(storageKey, value);
    } catch {
      // Ignore
    }
    return;
  }
  try {
    globalThis.sessionStorage.setItem(storageKey, value);
    globalThis.localStorage?.removeItem(storageKey);
  } catch {
    safeSetItem(storageKey, value, provider);
  }
}

export function clearAllStoredCredentials(): void {
  safeRemoveItem(GEMINI_API_KEY_STORAGE_KEY);
  safeRemoveItem(DEEPSEEK_API_KEY_STORAGE_KEY);
  for (const storageKey of collectAllSessionKeyStorageNames()) {
    safeRemoveItem(storageKey);
  }
  const profiles = loadAllStoredProfiles();
  const cleared: Record<string, StoredProviderProfile> = {};
  for (const [id, profile] of Object.entries(profiles)) {
    cleared[id] = { ...profile, apiKey: '' };
  }
  safeSetItem(AI_PROVIDER_PROFILES_STORAGE_KEY, JSON.stringify(cleared));
}

export function loadCustomProviders(): AiProviderDescriptor[] {
  const raw = safeGetItem(AI_CUSTOM_PROVIDERS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list: AiProviderDescriptor[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      const name = typeof obj.name === 'string' ? obj.name.trim() : '';
      const protocol: AiProtocol =
        obj.protocol === 'gemini-native' ? 'gemini-native' : 'openai-compatible';
      const defaultEndpoint =
        typeof obj.defaultEndpoint === 'string' ? obj.defaultEndpoint.trim() : '';
      const defaultModel =
        typeof obj.defaultModel === 'string' ? obj.defaultModel.trim() : '';
      const defaultSupportsVision = Boolean(obj.defaultSupportsVision);
      if (id && name && defaultEndpoint) {
        list.push(
          createCustomProviderDescriptor({
            id,
            name,
            protocol,
            defaultEndpoint,
            defaultModel: defaultModel || 'gpt-4o',
            defaultSupportsVision,
          }),
        );
      }
    }
    return list;
  } catch {
    return [];
  }
}

export function saveCustomProviders(
  providers: readonly AiProviderDescriptor[],
): AiProviderDescriptor[] {
  const customOnly = providers.filter((p) => p.isCustom);
  safeSetItem(AI_CUSTOM_PROVIDERS_STORAGE_KEY, JSON.stringify(customOnly));
  return [...customOnly];
}

export function listAllProviders(): AiProviderDescriptor[] {
  return [...BUILTIN_PROVIDERS, ...loadCustomProviders()];
}

export function resolveProviderDescriptor(providerId: AiProviderId): AiProviderDescriptor {
  const builtin = getBuiltinProvider(providerId);
  if (builtin) return builtin;
  const custom = loadCustomProviders().find((p) => p.id === providerId);
  if (custom) return custom;
  return BUILTIN_PROVIDERS[0]!;
}

export function upsertCustomProvider(params: {
  readonly id?: string;
  readonly name: string;
  readonly protocol: AiProtocol;
  readonly endpoint: string;
  readonly model: string;
  readonly supportsVision: boolean;
}): AiProviderDescriptor {
  const descriptor = createCustomProviderDescriptor({
    ...(params.id ? { id: params.id } : {}),
    name: params.name,
    protocol: params.protocol,
    defaultEndpoint: params.endpoint,
    defaultModel: params.model,
    defaultSupportsVision: params.supportsVision,
  });
  const existing = loadCustomProviders();
  const next = existing.some((p) => p.id === descriptor.id)
    ? existing.map((p) => (p.id === descriptor.id ? descriptor : p))
    : [...existing, descriptor];
  saveCustomProviders(next);
  return descriptor;
}

export function deleteCustomProvider(providerId: AiProviderId): void {
  const existing = loadCustomProviders();
  const next = existing.filter((p) => p.id !== providerId);
  saveCustomProviders(next);

  const profiles = loadAllStoredProfiles();
  if (profiles[providerId]) {
    delete profiles[providerId];
    safeSetItem(AI_PROVIDER_PROFILES_STORAGE_KEY, JSON.stringify(profiles), providerId);
  }
  if (loadActiveProvider() === providerId) {
    saveActiveProvider(DEFAULT_AI_PROVIDER);
  }
}

function loadAllStoredProfiles(): Record<string, StoredProviderProfile> {
  const raw = safeGetItem(AI_PROVIDER_PROFILES_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, StoredProviderProfile>;
    }
    return {};
  } catch {
    return {};
  }
}

function saveStoredProfile(provider: AiProviderId, profile: StoredProviderProfile): void {
  const all = loadAllStoredProfiles();
  all[provider] = profile;
  safeSetItem(AI_PROVIDER_PROFILES_STORAGE_KEY, JSON.stringify(all), provider);
}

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

  // Enforce HTTPS for non-local / non-private LAN endpoints to protect Bearer keys in transit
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

export function isPrivateOrLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '[::1]' ||
    lower === '::1' ||
    lower.endsWith('.local')
  ) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(lower)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(lower)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(lower);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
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

const OFFICIAL_SK_PROVIDER_HOSTS: Readonly<Record<string, string>> = {
  deepseek: 'deepseek.com',
  openai: 'api.openai.com',
  siliconflow: 'siliconflow.cn',
  openrouter: 'openrouter.ai',
  moonshot: 'moonshot.cn',
  qwen: 'aliyuncs.com',
};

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

export function validateApiKeyForProvider(
  provider: AiProviderId,
  rawKey: string,
  endpoint?: string,
  protocolOverride?: AiProtocol,
): ApiKeyValidationResult {
  const desc = resolveProviderDescriptor(provider);
  const protocol = protocolOverride ?? desc.protocol;
  const resolvedEndpoint = endpoint ?? desc.defaultEndpoint;
  if (protocol === 'gemini-native') {
    if (isOfficialGeminiEndpoint(resolvedEndpoint)) {
      return validateGeminiApiKey(rawKey);
    }
    // Custom Gemini proxy / relay endpoints may use non-AIza bearer/proxy keys or optional localhost keys
    const trimmed = rawKey.trim();
    if (!trimmed && isLocalhostUrl(resolvedEndpoint)) {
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
    rawKey,
    resolvedEndpoint,
    provider,
  );
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 10) {
    return trimmed ? '••••••' : '';
  }
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

export function loadActiveProvider(): AiProviderId {
  const stored = safeGetItem(AI_PROVIDER_STORAGE_KEY);
  if (!stored) return DEFAULT_AI_PROVIDER;
  if (getBuiltinProvider(stored)) return stored;
  if (loadCustomProviders().some((p) => p.id === stored)) return stored;
  return DEFAULT_AI_PROVIDER;
}

export function saveActiveProvider(provider: AiProviderId): AiProviderId {
  safeSetItem(AI_PROVIDER_STORAGE_KEY, provider, provider);
  return provider;
}

export function loadStoredApiKey(provider: AiProviderId = 'gemini'): string {
  const sessionScoped = readSecretKey(`tracemind.ai.sessionKey.${provider}`);
  if (sessionScoped) return sessionScoped;
  if (provider === 'gemini') {
    return readSecretKey(GEMINI_API_KEY_STORAGE_KEY) || (loadAllStoredProfiles().gemini?.apiKey ?? '');
  }
  if (provider === 'deepseek') {
    return readSecretKey(DEEPSEEK_API_KEY_STORAGE_KEY) || (loadAllStoredProfiles().deepseek?.apiKey ?? '');
  }
  return loadAllStoredProfiles()[provider]?.apiKey ?? '';
}

export function saveStoredApiKey(
  rawKey: string,
  provider: AiProviderId = 'gemini',
  endpoint?: string,
  protocolOverride?: AiProtocol,
): string {
  const validation = validateApiKeyForProvider(provider, rawKey, endpoint, protocolOverride);
  if (!validation.valid) {
    throw new AiClientError(
      'INVALID_API_KEY',
      validation.error ?? 'API Key 格式无效',
      provider,
    );
  }

  writeSecretKey(`tracemind.ai.sessionKey.${provider}`, validation.normalizedKey, provider);
  if (loadRememberApiKeysPref() || typeof globalThis.sessionStorage === 'undefined') {
    if (provider === 'gemini') {
      writeSecretKey(GEMINI_API_KEY_STORAGE_KEY, validation.normalizedKey, provider);
    } else if (provider === 'deepseek') {
      writeSecretKey(DEEPSEEK_API_KEY_STORAGE_KEY, validation.normalizedKey, provider);
    }
  }

  const current = loadProviderConfig(provider);
  saveStoredProfile(provider, {
    apiKey:
      loadRememberApiKeysPref() || typeof globalThis.sessionStorage === 'undefined'
        ? validation.normalizedKey
        : '',
    endpoint: endpoint ?? current.endpoint,
    model: current.model,
    supportsVision: current.supportsVision,
  });

  return validation.normalizedKey;
}

export function clearStoredApiKey(provider: AiProviderId = 'gemini'): void {
  safeRemoveItem(`tracemind.ai.sessionKey.${provider}`);
  if (provider === 'gemini') {
    safeRemoveItem(GEMINI_API_KEY_STORAGE_KEY);
  } else if (provider === 'deepseek') {
    safeRemoveItem(DEEPSEEK_API_KEY_STORAGE_KEY);
  }

  const all = loadAllStoredProfiles();
  const existing = all[provider];
  if (existing) {
    all[provider] = { ...existing, apiKey: '' };
    safeSetItem(AI_PROVIDER_PROFILES_STORAGE_KEY, JSON.stringify(all), provider);
  }
}

function normalizeLegacyGeminiModel(rawModel: string): string {
  const trimmed = rawModel.trim();
  if (!trimmed || trimmed === 'gemini-3.8-flash') {
    return DEFAULT_GEMINI_MODEL;
  }
  return trimmed;
}

export function loadStoredModel(provider: AiProviderId = 'gemini'): string {
  const fromProfile = loadAllStoredProfiles()[provider]?.model;
  if (fromProfile) {
    return provider === 'gemini' ? normalizeLegacyGeminiModel(fromProfile) : fromProfile;
  }
  if (provider === 'gemini') {
    return normalizeLegacyGeminiModel(safeGetItem(GEMINI_MODEL_STORAGE_KEY));
  }
  if (provider === 'deepseek') {
    return safeGetItem(DEEPSEEK_MODEL_STORAGE_KEY) || DEFAULT_DEEPSEEK_MODEL;
  }
  return resolveProviderDescriptor(provider).defaultModel;
}

export function saveStoredModel(
  rawModel: string,
  provider: AiProviderId = 'gemini',
): string {
  const fallback = resolveProviderDescriptor(provider).defaultModel;
  const normalized = rawModel.trim() || fallback;

  if (provider === 'gemini') {
    safeSetItem(GEMINI_MODEL_STORAGE_KEY, normalized, provider);
  } else if (provider === 'deepseek') {
    safeSetItem(DEEPSEEK_MODEL_STORAGE_KEY, normalized, provider);
  }

  const current = loadProviderConfig(provider);
  saveStoredProfile(provider, {
    apiKey: current.apiKey,
    endpoint: current.endpoint,
    model: normalized,
    supportsVision: current.supportsVision,
  });
  return normalized;
}

export function loadStoredDeepSeekEndpoint(): string {
  return safeGetItem(DEEPSEEK_ENDPOINT_STORAGE_KEY) || DEFAULT_DEEPSEEK_ENDPOINT;
}

export function saveStoredDeepSeekEndpoint(rawUrl: string): string {
  const check = validateEndpointUrl(rawUrl, 'openai-compatible');
  if (!check.valid) {
    throw new AiClientError(
      'INVALID_ENDPOINT',
      check.error ?? '请求地址格式无效',
      'deepseek',
    );
  }
  safeSetItem(DEEPSEEK_ENDPOINT_STORAGE_KEY, check.normalizedEndpoint, 'deepseek');
  return check.normalizedEndpoint;
}

export function loadStoredDeepSeekVision(): boolean {
  return safeGetItem(DEEPSEEK_VISION_STORAGE_KEY) === 'true';
}

export function saveStoredDeepSeekVision(supportsVision: boolean): boolean {
  safeSetItem(DEEPSEEK_VISION_STORAGE_KEY, supportsVision ? 'true' : 'false', 'deepseek');
  return supportsVision;
}

export interface ProviderConfigSnapshot {
  readonly provider: AiProviderId;
  readonly descriptor: AiProviderDescriptor;
  readonly apiKey: string;
  readonly model: string;
  readonly endpoint: string;
  readonly supportsVision: boolean;
  readonly isConfigured: boolean;
}

export function loadProviderConfig(provider: AiProviderId): ProviderConfigSnapshot {
  const descriptor = resolveProviderDescriptor(provider);
  const storedProfile = loadAllStoredProfiles()[provider];

  let apiKey = readSecretKey(`tracemind.ai.sessionKey.${provider}`) || (storedProfile?.apiKey ?? '');
  let model = storedProfile?.model ?? '';
  let endpoint = storedProfile?.endpoint ?? '';
  let supportsVision =
    storedProfile?.supportsVision ?? descriptor.defaultSupportsVision;

  if (provider === 'gemini') {
    apiKey = apiKey || readSecretKey(GEMINI_API_KEY_STORAGE_KEY);
    model = normalizeLegacyGeminiModel(safeGetItem(GEMINI_MODEL_STORAGE_KEY) || model);
    endpoint = endpoint || descriptor.defaultEndpoint;
    supportsVision = true;
  } else if (provider === 'deepseek') {
    apiKey = apiKey || readSecretKey(DEEPSEEK_API_KEY_STORAGE_KEY);
    model = safeGetItem(DEEPSEEK_MODEL_STORAGE_KEY) || model || descriptor.defaultModel;
    endpoint =
      safeGetItem(DEEPSEEK_ENDPOINT_STORAGE_KEY) || endpoint || descriptor.defaultEndpoint;
    const legacyVision = safeGetItem(DEEPSEEK_VISION_STORAGE_KEY);
    if (legacyVision) {
      supportsVision = legacyVision === 'true';
    }
  } else {
    model = model || descriptor.defaultModel;
    endpoint = endpoint || descriptor.defaultEndpoint;
  }

  const isConfigured = !descriptor.requiresApiKey || apiKey.length > 0;

  return {
    provider,
    descriptor,
    apiKey,
    model,
    endpoint,
    supportsVision,
    isConfigured,
  };
}

export function saveProviderFullConfig(params: {
  readonly provider: AiProviderId;
  readonly rawKey: string;
  readonly rawModel?: string;
  readonly rawEndpoint?: string;
  readonly supportsVision?: boolean;
}): ProviderConfigSnapshot {
  const descriptor = resolveProviderDescriptor(params.provider);
  const protocol = descriptor.protocol;

  let endpoint = descriptor.defaultEndpoint;
  if (params.rawEndpoint !== undefined || protocol === 'openai-compatible') {
    const endpointCheck = validateEndpointUrl(
      params.rawEndpoint ?? descriptor.defaultEndpoint,
      protocol,
    );
    if (!endpointCheck.valid) {
      throw new AiClientError(
        'INVALID_ENDPOINT',
        endpointCheck.error ?? '请求地址格式无效',
        params.provider,
      );
    }
    endpoint = endpointCheck.normalizedEndpoint;
  }

  const keyCheck = validateApiKeyForProvider(
    params.provider,
    params.rawKey,
    endpoint,
    protocol,
  );
  if (!keyCheck.valid) {
    throw new AiClientError(
      'INVALID_API_KEY',
      keyCheck.error ?? 'API Key 格式无效',
      params.provider,
    );
  }

  const model = (params.rawModel ?? '').trim() || descriptor.defaultModel;
  const supportsVision =
    protocol === 'gemini-native'
      ? true
      : (params.supportsVision ?? descriptor.defaultSupportsVision);

  const persistToLocal =
    loadRememberApiKeysPref() || typeof globalThis.sessionStorage === 'undefined';

  writeSecretKey(`tracemind.ai.sessionKey.${params.provider}`, keyCheck.normalizedKey, params.provider);

  if (params.provider === 'gemini') {
    if (persistToLocal) {
      writeSecretKey(GEMINI_API_KEY_STORAGE_KEY, keyCheck.normalizedKey, 'gemini');
    } else {
      safeRemoveLegacyLocalKeysOnly();
    }
    safeSetItem(GEMINI_MODEL_STORAGE_KEY, model, 'gemini');
  } else if (params.provider === 'deepseek') {
    if (persistToLocal) {
      writeSecretKey(DEEPSEEK_API_KEY_STORAGE_KEY, keyCheck.normalizedKey, 'deepseek');
    } else {
      safeRemoveLegacyLocalKeysOnly();
    }
    safeSetItem(DEEPSEEK_MODEL_STORAGE_KEY, model, 'deepseek');
    safeSetItem(DEEPSEEK_ENDPOINT_STORAGE_KEY, endpoint, 'deepseek');
    safeSetItem(DEEPSEEK_VISION_STORAGE_KEY, supportsVision ? 'true' : 'false', 'deepseek');
  }

  saveStoredProfile(params.provider, {
    apiKey: persistToLocal ? keyCheck.normalizedKey : '',
    endpoint,
    model,
    supportsVision,
  });

  return loadProviderConfig(params.provider);
}
