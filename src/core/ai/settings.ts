import {
  BUILTIN_PROVIDERS,
  createCustomProviderDescriptor,
  getBuiltinProvider,
} from './providers.ts';
import {
  validateEndpointSpecificApiKey,
  validateEndpointUrl,
  type ApiKeyValidationResult,
} from './settingsValidation.ts';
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

export {
  isOfficialDeepSeekEndpoint,
  isOfficialGeminiEndpoint,
  isOfficialProviderEndpoint,
  normalizeChatCompletionsEndpoint,
  validateEndpointUrl,
  validateGeminiApiKey,
  validateOpenAiCompatibleKey,
  type ApiKeyValidationResult,
  type EndpointValidationResult,
} from './settingsValidation.ts';
export { isLocalhostUrl, isPrivateOrLocalHost } from './providers.ts';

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

const memorySessionSecrets = new Map<string, string>();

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
  memorySessionSecrets.delete(key);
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

function shouldPersistApiKeysToLocal(): boolean {
  return loadRememberApiKeysPref() || typeof globalThis.sessionStorage === 'undefined';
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
      if (prof.apiKey) {
        memorySessionSecrets.set(`${SESSION_KEY_PREFIX}${providerId}`, prof.apiKey);
        if (typeof globalThis.sessionStorage !== 'undefined') {
          try {
            globalThis.sessionStorage.setItem(`${SESSION_KEY_PREFIX}${providerId}`, prof.apiKey);
          } catch {
            // Keep cleanly in memorySessionSecrets without touching localStorage
          }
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
  const mem = memorySessionSecrets.get(storageKey)?.trim();
  if (mem) return mem;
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
  const persistToLocal = shouldPersistApiKeysToLocal();
  if (persistToLocal) {
    memorySessionSecrets.delete(storageKey);
    safeSetItem(storageKey, value, provider);
    try {
      globalThis.sessionStorage?.setItem(storageKey, value);
    } catch {
      // Ignore
    }
    return;
  }

  // Strictly avoid persisting session-only secrets into localStorage when rememberKeys is off
  memorySessionSecrets.set(storageKey, value);
  try {
    globalThis.localStorage?.removeItem(storageKey);
  } catch {
    // Ignore
  }
  try {
    globalThis.sessionStorage.setItem(storageKey, value);
  } catch {
    // Retain cleanly in memorySessionSecrets for the active session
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
  const persistToLocal = shouldPersistApiKeysToLocal();
  all[provider] = {
    ...profile,
    apiKey: persistToLocal ? profile.apiKey : '',
  };
  safeSetItem(AI_PROVIDER_PROFILES_STORAGE_KEY, JSON.stringify(all), provider);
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
  return validateEndpointSpecificApiKey({
    provider,
    rawKey,
    endpoint: resolvedEndpoint,
    protocol,
  });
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
  const persistToLocal = shouldPersistApiKeysToLocal();
  saveStoredProfile(provider, {
    apiKey: persistToLocal ? current.apiKey : '',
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
