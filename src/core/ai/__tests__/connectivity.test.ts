import { describe, expect, it, vi } from 'vitest';
import { AiClientError, testAiProviderConnection, validateEndpointUrl } from '../index.ts';

describe('testAiProviderConnection', () => {
  it('succeeds cleanly on OpenAI-compatible endpoints and local keyless Ollama probes', async () => {
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await testAiProviderConnection({
      providerId: 'ollama',
      protocol: 'openai-compatible',
      endpoint: 'http://localhost:11434/v1',
      apiKey: '',
      model: 'qwen2.5vl:7b',
      fetchFn: okFetch,
    });

    expect(res.ok).toBe(true);
    expect(res.endpoint).toBe('http://localhost:11434/v1/chat/completions');
    expect(res.message).toContain('连接成功');
    expect(okFetch).toHaveBeenCalledTimes(1);
  });

  it('probes Gemini endpoints with x-goog-api-key header and surfaces HTTP 401/404/402 diagnostics', async () => {
    const geminiFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }),
        { status: 200 },
      ),
    );

    const res = await testAiProviderConnection({
      providerId: 'gemini',
      protocol: 'gemini-native',
      apiKey: 'AIzaTestPlaceholderKey_000000000000000000',
      model: 'gemini-2.5-flash',
      fetchFn: geminiFetch,
    });
    expect(res.ok).toBe(true);
    const [url, init] = geminiFetch.mock.calls[0]!;
    expect(String(url)).toContain('/models/gemini-2.5-flash:generateContent');
    expect(String(url)).not.toContain('key=');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'AIzaTestPlaceholderKey_000000000000000000',
    );

    const failFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Model not found' } }), {
        status: 404,
      }),
    );
    await expect(
      testAiProviderConnection({
        providerId: 'deepseek',
        apiKey: 'sk-test-placeholder-0000000000000000',
        model: 'bad-model',
        fetchFn: failFetch,
      }),
    ).rejects.toMatchObject({
      code: 'MODEL_NOT_FOUND',
      status: 404,
    } satisfies Partial<AiClientError>);
  });

  it('does not leak builtin Gemini defaults into unsaved custom-new connection probes and normalizes custom Gemini URLs', async () => {
    await expect(
      testAiProviderConnection({
        providerId: 'custom-new',
        protocol: 'openai-compatible',
        endpoint: '',
        apiKey: 'sk-test-placeholder-0000000000000000',
        model: 'gpt-4o',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_ENDPOINT',
    } satisfies Partial<AiClientError>);

    await expect(
      testAiProviderConnection({
        providerId: 'custom-new',
        protocol: 'openai-compatible',
        endpoint: 'https://api.example.com/v1/chat/completions',
        apiKey: 'sk-test-placeholder-0000000000000000',
        model: '',
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    } satisfies Partial<AiClientError>);

    expect(validateEndpointUrl('not-a-url', 'gemini-native').valid).toBe(false);
    expect(validateEndpointUrl('https://proxy.example.com/v1beta/models/', 'gemini-native')).toEqual({
      valid: true,
      normalizedEndpoint: 'https://proxy.example.com/v1beta/models',
    });
  });
});
