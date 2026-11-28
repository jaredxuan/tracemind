import { describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_PROVIDERS,
  analyzeCanvasWithOpenAiCompatible,
  createCustomProviderDescriptor,
  inferModelSupportsVision,
  validateApiKeyForProvider,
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
