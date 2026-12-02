import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AI_PROVIDER_PROFILES_STORAGE_KEY,
  BUILTIN_PROVIDERS,
  DEEPSEEK_API_KEY_STORAGE_KEY,
  GEMINI_API_KEY_STORAGE_KEY,
  analyzeCanvasWithGemini,
  analyzeCanvasWithOpenAiCompatible,
  clearAllStoredCredentials,
  createCustomProviderDescriptor,
  inferModelSupportsVision,
  isLocalhostUrl,
  loadProviderConfig,
  loadRememberApiKeysPref,
  saveProviderFullConfig,
  saveRememberApiKeysPref,
  saveStoredModel,
  validateApiKeyForProvider,
  validateEndpointUrl,
} from '../index.ts';

describe('AI Provider Catalog & Validation', () => {
  it('includes SiliconFlow, Zhipu GLM, Qwen, DeepSeek, OpenAI, OpenRouter, Moonshot, and Ollama', () => {
    const ids = BUILTIN_PROVIDERS.map((p) => p.id);
    expect(ids).toEqual([
      'gemini',
      'siliconflow',
      'zhipu',
      'qwen',
      'deepseek',
      'openai',
      'openrouter',
      'moonshot',
      'ollama',
    ]);

    const siliconflow = BUILTIN_PROVIDERS.find((p) => p.id === 'siliconflow')!;
    expect(siliconflow.defaultEndpoint).toBe('https://api.siliconflow.cn/v1/chat/completions');
    expect(siliconflow.defaultSupportsVision).toBe(true);
    expect(siliconflow.defaultModel).toBe('Qwen/Qwen2.5-VL-72B-Instruct');
  });

  it('infers vision capability accurately for VL vs text-only models', () => {
    expect(inferModelSupportsVision('Qwen/Qwen2.5-VL-72B-Instruct')).toBe(true);
    expect(inferModelSupportsVision('glm-4v-flash')).toBe(true);
    expect(inferModelSupportsVision('deepseek-ai/DeepSeek-V3')).toBe(false);
    expect(inferModelSupportsVision('deepseek-chat')).toBe(false);
    expect(inferModelSupportsVision('gpt-4o')).toBe(true);
  });

  it('validates provider-specific API keys (Zhipu id.secret, SiliconFlow sk-, optional Ollama)', () => {
    expect(
      validateApiKeyForProvider(
        'siliconflow',
        'sk-test-placeholder-0000000000000000',
      ).valid,
    ).toBe(true);
    expect(validateApiKeyForProvider('siliconflow', 'not-sk-key').valid).toBe(false);

    // Zhipu keys use <id>.<secret> without sk- prefix
    expect(
      validateApiKeyForProvider('zhipu', 'test1234567890.secretabcdef').valid,
    ).toBe(true);

    // Ollama local endpoint allows empty API key
    expect(validateApiKeyForProvider('ollama', '').valid).toBe(true);
  });

  it('allows creating custom provider descriptors with local optional-auth detection', () => {
    const localCustom = createCustomProviderDescriptor({
      name: '本地 LM Studio',
      protocol: 'openai-compatible',
      defaultEndpoint: 'http://127.0.0.1:1234/v1/chat/completions',
      defaultModel: 'qwen2.5-vl-7b',
      defaultSupportsVision: true,
    });
    expect(localCustom.isCustom).toBe(true);
    expect(localCustom.requiresApiKey).toBe(false);
    expect(localCustom.id.startsWith('custom-')).toBe(true);

    const cloudCustom = createCustomProviderDescriptor({
      name: '火山方舟',
      protocol: 'openai-compatible',
      defaultEndpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
      defaultModel: 'doubao-1-5-vision-pro',
      defaultSupportsVision: true,
    });
    expect(cloudCustom.requiresApiKey).toBe(true);
  });

  it('sends SiliconFlow multimodal requests and Ollama keyless requests cleanly', async () => {
    const sfFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  diagnosis: '苹果结构标注完成',
                  tracePaths: [{ d: 'M 100 100 L 200 100', stepLabel: '引线' }],
                  traceLabels: [
                    { text: '果蒂', x: 220, y: 100, color: '#10b981', fontSize: 18, stepIndex: 0 },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const sfResult = await analyzeCanvasWithOpenAiCompatible({
      providerId: 'siliconflow',
      providerLabel: '硅基流动',
      snapshot: {
        base64Data: 'AQID',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,AQID',
        width: 1000,
        height: 800,
        cols: 10,
        rows: 10,
      },
      supportsVision: true,
      mode: 'qa-annotate',
      apiKey: 'sk-test-placeholder-0000000000000000',
      fetchFn: sfFetch,
    });

    expect(String(sfFetch.mock.calls[0]![0])).toBe('https://api.siliconflow.cn/v1/chat/completions');
    expect(sfResult.provider).toBe('siliconflow');
    expect(sfResult.providerLabel).toBe('硅基流动');
    expect(sfResult.traceLabels[0]?.text).toBe('果蒂');

    const ollamaFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  diagnosis: '本地识别完成',
                  tracePaths: [],
                  traceLabels: [
                    { text: '2', x: 300, y: 200, color: '#10b981', fontSize: 22, stepIndex: 0 },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const ollamaResult = await analyzeCanvasWithOpenAiCompatible({
      providerId: 'ollama',
      apiKey: '',
      snapshot: {
        base64Data: 'AQID',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,AQID',
        width: 1000,
        height: 800,
        cols: 10,
        rows: 10,
      },
      supportsVision: true,
      mode: 'qa-annotate',
      fetchFn: ollamaFetch,
    });

    const ollamaHeaders = ollamaFetch.mock.calls[0]![1]?.headers as Record<string, string>;
    expect(ollamaHeaders.Authorization).toBeUndefined();
    expect(ollamaResult.provider).toBe('ollama');
  });
});

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => Array.from(map.keys())[index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, String(value));
    },
  };
}

describe('API Credential Privacy & Endpoint Security Hardening', () => {
  const originalLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const originalSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: createMemoryStorage(),
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: createMemoryStorage(),
    });
  });

  afterEach(() => {
    if (originalLocal) {
      Object.defineProperty(globalThis, 'localStorage', originalLocal);
    }
    if (originalSession) {
      Object.defineProperty(globalThis, 'sessionStorage', originalSession);
    }
  });

  it('defaults API keys to sessionStorage, enforces HTTPS for remote endpoints, and wipes all keys cleanly', () => {
    expect(loadRememberApiKeysPref()).toBe(false);

    expect(
      validateEndpointUrl('http://api.example.com/v1/chat/completions', 'openai-compatible').valid,
    ).toBe(false);
    expect(
      validateEndpointUrl('http://127.0.0.1:11434/v1/chat/completions', 'openai-compatible').valid,
    ).toBe(true);
    expect(
      validateEndpointUrl('http://192.168.1.42:8000/v1/chat/completions', 'openai-compatible').valid,
    ).toBe(true);

    saveProviderFullConfig({
      provider: 'gemini',
      rawKey: 'AIzaSyTestSessionOnly1234567890abcd',
      rawModel: 'gemini-2.5-flash',
    });
    expect(loadProviderConfig('gemini').apiKey).toBe('AIzaSyTestSessionOnly1234567890abcd');
    expect(globalThis.localStorage.getItem('tracemind.gemini.apiKey')).toBeNull();
    expect(globalThis.sessionStorage.getItem('tracemind.ai.sessionKey.gemini')).toBe(
      'AIzaSyTestSessionOnly1234567890abcd',
    );

    saveRememberApiKeysPref(true);
    expect(globalThis.localStorage.getItem('tracemind.gemini.apiKey')).toBe(
      'AIzaSyTestSessionOnly1234567890abcd',
    );

    saveRememberApiKeysPref(false);
    expect(globalThis.localStorage.getItem('tracemind.gemini.apiKey')).toBeNull();
    expect(loadProviderConfig('gemini').apiKey).toBe('AIzaSyTestSessionOnly1234567890abcd');

    saveRememberApiKeysPref(true);
    clearAllStoredCredentials();
    expect(loadProviderConfig('gemini').apiKey).toBe('');
    expect(globalThis.sessionStorage.getItem('tracemind.ai.sessionKey.gemini')).toBeNull();
    expect(globalThis.localStorage.getItem('tracemind.ai.sessionKey.gemini')).toBeNull();
    expect(globalThis.localStorage.getItem('tracemind.gemini.apiKey')).toBeNull();
  });

  it('prevents saveStoredModel from leaking sessionStorage API keys into localStorage', () => {
    saveRememberApiKeysPref(false);
    saveProviderFullConfig({
      provider: 'gemini',
      rawKey: 'AIzaSyTestSessionSecretModelLeakGuard01',
      rawModel: 'gemini-2.5-flash',
    });
    saveProviderFullConfig({
      provider: 'deepseek',
      rawKey: 'sk-session-deepseek-secret-0000000000',
      rawModel: 'deepseek-chat',
    });

    // Mutating model preferences must NEVER promote session-only API keys to localStorage
    saveStoredModel('gemini-2.5-pro', 'gemini');
    saveStoredModel('deepseek-reasoner', 'deepseek');

    const storedProfiles = JSON.parse(
      globalThis.localStorage.getItem(AI_PROVIDER_PROFILES_STORAGE_KEY) ?? '{}',
    ) as Record<string, { apiKey?: string; model?: string }>;
    expect(storedProfiles.gemini?.model).toBe('gemini-2.5-pro');
    expect(storedProfiles.gemini?.apiKey).toBe('');
    expect(storedProfiles.deepseek?.model).toBe('deepseek-reasoner');
    expect(storedProfiles.deepseek?.apiKey).toBe('');
    expect(globalThis.localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY)).toBeNull();
    expect(globalThis.localStorage.getItem(DEEPSEEK_API_KEY_STORAGE_KEY)).toBeNull();

    // Runtime session still retains active keys properly
    expect(loadProviderConfig('gemini').apiKey).toBe('AIzaSyTestSessionSecretModelLeakGuard01');
    expect(loadProviderConfig('deepseek').apiKey).toBe('sk-session-deepseek-secret-0000000000');
  });

  it('strips IPv6 brackets for [::1], treats private LAN hosts as local/key-optional, and guards Gemini URLs', async () => {
    expect(isLocalhostUrl('http://[::1]:11434/v1/chat/completions')).toBe(true);
    expect(isLocalhostUrl('http://192.168.1.42:8000/v1/chat/completions')).toBe(true);
    expect(isLocalhostUrl('http://10.0.5.12:11434/v1/chat/completions')).toBe(true);
    expect(isLocalhostUrl('http://172.16.0.10:8000/v1/chat/completions')).toBe(true);
    expect(isLocalhostUrl('http://172.31.255.10:8000/v1/chat/completions')).toBe(true);
    expect(isLocalhostUrl('http://172.15.0.10:8000/v1/chat/completions')).toBe(false);
    expect(isLocalhostUrl('http://172.32.0.10:8000/v1/chat/completions')).toBe(false);
    expect(isLocalhostUrl('https://8.8.8.8/v1/chat/completions')).toBe(false);

    expect(
      validateApiKeyForProvider('openai', '', 'http://[::1]:11434/v1/chat/completions').valid,
    ).toBe(true);
    expect(
      validateApiKeyForProvider('openai', '', 'http://192.168.31.8:8000/v1/chat/completions').valid,
    ).toBe(true);
    expect(
      validateApiKeyForProvider('gemini', '', 'http://[::1]:8080/v1beta/models', 'gemini-native')
        .valid,
    ).toBe(true);

    expect(
      validateEndpointUrl(
        'https://generativelanguage.googleapis.com/v1beta/models?key=AIzaLeak',
        'gemini-native',
      ).valid,
    ).toBe(false);
    expect(
      validateEndpointUrl(
        'https://user:pass@generativelanguage.googleapis.com/v1beta/models',
        'gemini-native',
      ).valid,
    ).toBe(false);

    await expect(
      analyzeCanvasWithGemini({
        endpointBase: 'http://public-gemini-relay.example.com/v1beta/models',
        snapshot: {
          base64Data: 'AQID',
          mimeType: 'image/png',
          dataUrl: 'data:image/png;base64,AQID',
          width: 800,
          height: 600,
          cols: 10,
          rows: 10,
        },
        mode: 'stem-solver',
        apiKey: 'proxy-token-1234',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ENDPOINT' });
  });
});
