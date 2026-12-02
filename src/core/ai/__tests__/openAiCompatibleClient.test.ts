import { describe, expect, it, vi } from 'vitest';
import { computeStrokeBoundingBox } from '../../canvas/eraser.ts';
import type { Stroke } from '../../canvas/types.ts';
import { buildStrokeGeometrySummary } from '../../vision/strokeSummary.ts';
import {
  analyzeCanvasWithOpenAiCompatible,
  buildOpenAiCompatibleRequestBody,
} from '../openAiCompatibleClient.ts';
import {
  normalizeChatCompletionsEndpoint,
  validateEndpointUrl,
  validateOpenAiCompatibleKey,
} from '../settings.ts';
import {
  AiClientError,
  DEFAULT_DEEPSEEK_ENDPOINT,
  DEFAULT_DEEPSEEK_MODEL,
} from '../types.ts';

function createSampleSummary() {
  const pts = [
    { x: 200, y: 400, pressure: 0.5, t: 0 },
    { x: 500, y: 400, pressure: 0.5, t: 20 },
  ];
  const stroke: Stroke = {
    id: 's1',
    pageId: 'p1',
    points: pts,
    style: { tool: 'pen', color: '#18181b', size: 4, opacity: 1 },
    bbox: computeStrokeBoundingBox(pts, 4),
    createdAt: 1,
  };
  return buildStrokeGeometrySummary({
    strokes: [stroke],
    width: 1000,
    height: 800,
    userPrompt: '绘制水平线的中垂线',
  });
}

describe('DeepSeek / OpenAI-compatible settings validation', () => {
  it('enforces sk- prefix on official DeepSeek endpoints and allows custom tokens on proxy/custom hosts', () => {
    expect(validateOpenAiCompatibleKey('bad-key', DEFAULT_DEEPSEEK_ENDPOINT).valid).toBe(false);
    expect(
      validateOpenAiCompatibleKey('sk-test-placeholder-0000000000000000', DEFAULT_DEEPSEEK_ENDPOINT)
        .valid,
    ).toBe(true);
    expect(
      validateOpenAiCompatibleKey('custom-local-token-1234', 'http://localhost:11434/v1/chat/completions')
        .valid,
    ).toBe(true);
    // Built-in provider pointed at a third-party proxy allows custom relay tokens
    expect(
      validateOpenAiCompatibleKey(
        'relay-token-abcdef12',
        'https://my-relay.example.com/v1/chat/completions',
        'openai',
      ).valid,
    ).toBe(true);
  });

  it('normalizes OpenAI-compatible base URLs to /chat/completions cleanly', () => {
    expect(normalizeChatCompletionsEndpoint('https://api.deepseek.com/chat/completions')).toBe(
      'https://api.deepseek.com/chat/completions',
    );
    expect(normalizeChatCompletionsEndpoint('https://api.openai.com/v1/')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    expect(validateEndpointUrl('not-a-url').valid).toBe(false);
    expect(validateEndpointUrl('https://api.deepseek.com/chat/completions').valid).toBe(true);
  });
});

describe('analyzeCanvasWithOpenAiCompatible', () => {
  it('constructs strict JSON-mode payload with geometric summary and user hint', () => {
    const summary = createSampleSummary();
    const body = buildOpenAiCompatibleRequestBody({
      summary,
      mode: 'stem-solver',
      model: DEFAULT_DEEPSEEK_MODEL,
    });

    expect(body.model).toBe('deepseek-chat');
    expect(body.response_format).toEqual({ type: 'json_object' });
    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(messages[0]?.content).toContain('JSON');
    expect(messages[1]?.content).toContain('绘制水平线的中垂线');
    expect(messages[1]?.content).toContain('horizontal-line');
  });

  it('constructs multimodal image_url payload when OpenAI-compatible Vision is enabled (e.g. GLM-4V / Qwen-VL)', () => {
    const body = buildOpenAiCompatibleRequestBody({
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
      userPrompt: '标注苹果各部分结构',
      mode: 'qa-annotate',
      model: 'glm-4v-flash',
      endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    });

    expect(body.model).toBe('glm-4v-flash');
    expect(body.response_format).toBeUndefined();
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    const userContent = messages[1]?.content as Array<{
      type: string;
      text?: string;
      image_url?: { url: string };
    }>;
    expect(Array.isArray(userContent)).toBe(true);
    expect(userContent[0]?.text).toContain('标注苹果各部分结构');
    expect(userContent[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,AQID' },
    });
  });

  it('calls default DeepSeek endpoint with Bearer auth and parses strict JSON tracePaths', async () => {
    const summary = createSampleSummary();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  diagnosis: '在 x=350 处构造水平线 AB 的垂直平分线',
                  tracePaths: [
                    { d: 'M 350 260 L 350 540', stepLabel: '绘制垂直平分线' },
                    { d: 'M 200 400 L 350 260', stepLabel: '连接左端点与交点' },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await analyzeCanvasWithOpenAiCompatible({
      summary,
      mode: 'stem-solver',
      apiKey: 'sk-test-placeholder-0000000000000000',
      fetchFn: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(DEFAULT_DEEPSEEK_ENDPOINT);
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer sk-test-placeholder-0000000000000000',
    );
    expect(result.provider).toBe('deepseek');
    expect(result.model).toBe('deepseek-chat');
    expect(result.tracePaths).toHaveLength(2);
  });

  it('maps HTTP 401/402/429 errors to structured AiClientError codes', async () => {
    const summary = createSampleSummary();
    const fail401Fetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Authentication Fails' } }), {
        status: 401,
      }),
    );

    await expect(
      analyzeCanvasWithOpenAiCompatible({
        summary,
        mode: 'art-redline',
        apiKey: 'sk-test-placeholder-0000000000000000',
        fetchFn: fail401Fetch,
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });

    const fail402Fetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Insufficient Balance' } }), {
        status: 402,
      }),
    );

    await expect(
      analyzeCanvasWithOpenAiCompatible({
        summary,
        mode: 'qa-annotate',
        apiKey: 'sk-test-placeholder-0000000000000000',
        fetchFn: fail402Fetch,
      }),
    ).rejects.toBeInstanceOf(AiClientError);

    await expect(
      analyzeCanvasWithOpenAiCompatible({
        summary,
        mode: 'qa-annotate',
        apiKey: 'sk-test-placeholder-0000000000000000',
        fetchFn: fail402Fetch,
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_BALANCE', status: 402 });
  });

  it('requests traceAnchors and injects landmark & Socratic instructions into DeepSeek text and OpenAI vision prompts', () => {
    const textBody = buildOpenAiCompatibleRequestBody({
      summary: {
        width: 1000,
        height: 800,
        cols: 10,
        rows: 10,
        strokeCount: 1,
        occupiedCells: ['C4'],
        overallBounds: { minX: 200, minY: 300, maxX: 280, maxY: 360 },
        descriptors: [],
        junctions: [],
        userPrompt: '',
        promptText: 'Canvas Space: 1000x800px',
      },
      mode: 'stem-solver',
      model: 'deepseek-chat',
      guidanceMode: 'socratic',
      strokeAnchorContext: 'Occupied Cells: C4, Center=(240,330)',
    });
    const textMsgs = textBody.messages as Array<{ role: string; content: string }>;
    expect(textMsgs[0]?.content).toContain('SOCRATIC 3-TIER SCAFFOLDING PROTOCOL');
    expect(textMsgs[0]?.content).toContain('Occupied Cells: C4, Center=(240,330)');
    expect(textMsgs[1]?.content).toContain('traceAnchors');
    expect(textMsgs[0]?.content).not.toContain('PROCESS TELEMETRY CONTEXT');

    const visionBody = buildOpenAiCompatibleRequestBody({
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
      mode: 'art-redline',
      model: 'gpt-4o',
      guidanceMode: 'socratic',
    });
    const visionSys = (visionBody.messages as Array<{ content: string }>)[0]!.content;
    expect(visionSys).toContain('traceAnchors');
    expect(visionSys).toContain('SOCRATIC 3-TIER SCAFFOLDING PROTOCOL');
  });

  it('includes multi-turn follow-up seed and prior history messages for both Vision and DeepSeek text requests', () => {
    const followUp = {
      previousDiagnosis: '前序结论：$AH = 6$',
      anchorsSummary: '- ① 垂足 H [坐标 (640,520)]',
      history: [
        { id: 'u1', role: 'user' as const, text: '这步依据什么定理？', createdAt: 10 },
        { id: 'a1', role: 'assistant' as const, text: '等腰直角三角形斜边比为 $\\sqrt{2}$。', createdAt: 11 },
      ],
      question: '换一种辅助线怎么作？',
    };

    const textBody = buildOpenAiCompatibleRequestBody({
      summary: createSampleSummary(),
      mode: 'stem-solver',
      model: 'deepseek-chat',
      followUpContext: followUp,
    });
    const textMsgs = textBody.messages as Array<{ role: string; content: string }>;
    expect(textMsgs[0]?.content).toContain('MULTI-TURN FOLLOW-UP MODE');
    expect(textMsgs.some((m) => m.role === 'assistant' && m.content.includes('$AH = 6$'))).toBe(
      true,
    );
    expect(textMsgs[textMsgs.length - 1]?.role).toBe('user');
    expect(textMsgs[textMsgs.length - 1]?.content).toContain('换一种辅助线怎么作？');

    const visionBody = buildOpenAiCompatibleRequestBody({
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
      mode: 'stem-solver',
      model: 'gpt-4o',
      followUpContext: followUp,
    });
    const visionMsgs = visionBody.messages as Array<{ role: string; content: unknown }>;
    expect(visionMsgs.length).toBeGreaterThanOrEqual(5);
    const lastVisionParts = visionMsgs[visionMsgs.length - 1]?.content as Array<{ text?: string }>;
    expect(lastVisionParts[0]?.text).toContain('换一种辅助线怎么作？');
  });

  it('sends json_object response_format for compatible vision endpoints and retries losslessly when HTTP 400 rejects it', async () => {
    const okVisionBody = buildOpenAiCompatibleRequestBody({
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
      model: 'gpt-4o',
      endpoint: 'https://api.openai.com/v1/chat/completions',
    });
    expect(okVisionBody.response_format).toEqual({ type: 'json_object' });

    const fallbackFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: 'Unsupported parameter: response_format json_object is not supported on this relay' },
          }),
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '好的，分析如下：\n{"diagnosis":"视觉中转回退解析成功","traceAnchors":[{"number":1,"x":400,"y":300,"title":"焦点","detail":"回退重试成功","stepIndex":0}],"tracePaths":[],"traceLabels":[]}\n请继续作答。',
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const res = await analyzeCanvasWithOpenAiCompatible({
      providerId: 'openai',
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
      fetchFn: fallbackFetch,
    });

    expect(fallbackFetch).toHaveBeenCalledTimes(2);
    const firstPayload = JSON.parse(String(fallbackFetch.mock.calls[0]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    const retryPayload = JSON.parse(String(fallbackFetch.mock.calls[1]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(firstPayload.response_format).toEqual({ type: 'json_object' });
    expect(retryPayload.response_format).toBeUndefined();
    expect(res.diagnosis).toBe('视觉中转回退解析成功');
    expect(res.traceAnchors?.[0]?.title).toBe('焦点');
  });
});
