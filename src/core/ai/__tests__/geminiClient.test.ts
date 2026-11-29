import { describe, expect, it, vi } from 'vitest';
import type { GridSnapshotResult } from '../../vision/gridSnapshot.ts';
import {
  DEFAULT_GEMINI_MODEL,
  GeminiApiError,
  analyzeCanvasWithGemini,
  buildAnalysisPrompt,
  buildGeminiRequestBody,
  computeTotalTraceSteps,
  isValidSvgPathData,
  parseAndValidateGeminiResponse,
  validateGeminiApiKey,
} from '../index.ts';

const SAMPLE_SNAPSHOT: GridSnapshotResult = {
  base64Data: 'AQID',
  mimeType: 'image/png',
  dataUrl: 'data:image/png;base64,AQID',
  width: 1000,
  height: 800,
  cols: 10,
  rows: 10,
};

describe('validateGeminiApiKey', () => {
  it('rejects empty, whitespace-containing, and malformed keys', () => {
    expect(validateGeminiApiKey('').valid).toBe(false);
    expect(validateGeminiApiKey('   ').valid).toBe(false);
    expect(validateGeminiApiKey('sk-openai-123456').valid).toBe(false);
    expect(validateGeminiApiKey('AIzaTooShort').valid).toBe(false);
    expect(validateGeminiApiKey('AIzaSyA1234567890_invalid space_123456789').valid).toBe(false);
  });

  it('accepts valid Gemini API key format and trims outer whitespace', () => {
    const res = validateGeminiApiKey('  AIzaTestPlaceholderKey_000000000000000000  ');
    expect(res.valid).toBe(true);
    expect(res.normalizedKey).toBe('AIzaTestPlaceholderKey_000000000000000000');
  });
});

describe('isValidSvgPathData & parseAndValidateGeminiResponse', () => {
  it('validates clean SVG path data and rejects script/invalid strings', () => {
    expect(isValidSvgPathData('M 100 200 L 400 350')).toBe(true);
    expect(isValidSvgPathData('M 10 20 Q 100 50 200 120 Z')).toBe(true);
    expect(isValidSvgPathData('L 10 20')).toBe(false);
    expect(isValidSvgPathData('<script>alert(1)</script>')).toBe(false);
  });

  it('parses strict Gemini JSON schema output and strips optional code fences', () => {
    const payload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: '```json\n{"diagnosis":"在 C3-E6 区域存在透视倾斜","tracePaths":[{"d":"M 120 140 L 420 320","stepLabel":"绘制中轴参考线"},{"d":"M 200 200 C 260 150 320 250 380 200","stepLabel":"修正肩线轮廓"}]}\n```',
              },
            ],
          },
        },
      ],
    };

    const parsed = parseAndValidateGeminiResponse(payload, 'art-redline', DEFAULT_GEMINI_MODEL);
    expect(parsed.mode).toBe('art-redline');
    expect(parsed.diagnosis).toContain('C3-E6');
    expect(parsed.tracePaths).toHaveLength(2);
    expect(parsed.traceLabels).toEqual([]);
    expect(parsed.tracePaths[0]?.stepLabel).toBe('绘制中轴参考线');
  });

  it('supports label-only responses and anti-redraw prompt instructions', () => {
    const prompt = buildAnalysisPrompt('qa-annotate', 1000, 800, '直接回答画板上的问题');
    expect(prompt).toContain('CRITICAL ANTI-REDRAW RULE');
    expect(prompt).toContain('直接回答画板上的问题');

    const labelOnlyPayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  diagnosis: '1 + 1 等于 2',
                  tracePaths: [],
                  traceLabels: [
                    { text: '2', x: 380, y: 240, color: '#10b981', fontSize: 24, stepIndex: 0 },
                  ],
                }),
              },
            ],
          },
        },
      ],
    };

    const parsed = parseAndValidateGeminiResponse(
      labelOnlyPayload,
      'qa-annotate',
      DEFAULT_GEMINI_MODEL,
    );
    expect(parsed.tracePaths).toHaveLength(0);
    expect(parsed.traceLabels).toHaveLength(1);
    expect(parsed.traceLabels[0]?.text).toBe('2');
    expect(computeTotalTraceSteps(parsed.tracePaths, parsed.traceLabels)).toBe(1);
  });

  it('compacts sparse trailing stepIndex gaps beyond tracePaths.length', () => {
    const sparsePayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  diagnosis: '包含跳步索引的标注',
                  tracePaths: [
                    { d: 'M 100 100 L 200 200', stepLabel: '第一步' },
                  ],
                  traceLabels: [
                    { text: 'L1', x: 210, y: 200, color: '#10b981', fontSize: 18, stepIndex: 0 },
                    { text: 'L2', x: 300, y: 250, color: '#10b981', fontSize: 18, stepIndex: 9 },
                  ],
                }),
              },
            ],
          },
        },
      ],
    };

    const parsed = parseAndValidateGeminiResponse(
      sparsePayload,
      'qa-annotate',
      DEFAULT_GEMINI_MODEL,
    );
    expect(parsed.traceLabels.map((l) => l.stepIndex)).toEqual([0, 1]);
    expect(computeTotalTraceSteps(parsed.tracePaths, parsed.traceLabels)).toBe(2);
  });

  it('throws INVALID_RESPONSE when tracePaths has no valid SVG commands', () => {
    const badPayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  diagnosis: '测试说明',
                  tracePaths: [{ d: 'not-a-path', stepLabel: '无效' }],
                }),
              },
            ],
          },
        },
      ],
    };

    expect(() =>
      parseAndValidateGeminiResponse(badPayload, 'stem-solver', DEFAULT_GEMINI_MODEL),
    ).toThrowError(GeminiApiError);
  });
});

describe('analyzeCanvasWithGemini', () => {
  it('throws MISSING_API_KEY when no key is provided or stored', async () => {
    await expect(
      analyzeCanvasWithGemini({
        snapshot: SAMPLE_SNAPSHOT,
        mode: 'stem-solver',
        apiKey: '',
      }),
    ).rejects.toMatchObject({ code: 'MISSING_API_KEY' });
  });

  it('calls default gemini-3.8-flash endpoint with strict JSON schema and parses response', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      diagnosis: '连接辅助线 AC 构成直角三角形',
                      tracePaths: [
                        { d: 'M 150 200 L 550 400', stepLabel: '连接辅助线 AC' },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await analyzeCanvasWithGemini({
      snapshot: SAMPLE_SNAPSHOT,
      mode: 'stem-solver',
      apiKey: 'AIzaTestPlaceholderKey_000000000000000000',
      fetchFn: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0]!;
    expect(String(calledUrl)).toContain(`/models/${DEFAULT_GEMINI_MODEL}:generateContent`);
    expect(init?.method).toBe('POST');
    expect(result.model).toBe('gemini-3.8-flash');
    expect(result.tracePaths[0]?.d).toBe('M 150 200 L 550 400');
  });

  it('maps HTTP 400 API_KEY_INVALID, 401/403, and 429 failures to structured GeminiApiError codes', async () => {
    const invalidKey400Fetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            message: 'API key not valid. Please pass a valid API key.',
            details: [{ reason: 'API_KEY_INVALID' }],
          },
        }),
        { status: 400 },
      ),
    );

    await expect(
      analyzeCanvasWithGemini({
        snapshot: SAMPLE_SNAPSHOT,
        mode: 'stem-solver',
        apiKey: 'AIzaTestPlaceholderKey_000000000000000000',
        fetchFn: invalidKey400Fetch,
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 400 });

    const authFailFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'API key not valid.' } }), { status: 403 }),
    );

    await expect(
      analyzeCanvasWithGemini({
        snapshot: SAMPLE_SNAPSHOT,
        mode: 'art-redline',
        apiKey: 'AIzaTestPlaceholderKey_000000000000000000',
        fetchFn: authFailFetch,
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 403 });

    const rateFailFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Quota exceeded.' } }), { status: 429 }),
    );

    await expect(
      analyzeCanvasWithGemini({
        snapshot: SAMPLE_SNAPSHOT,
        mode: 'art-redline',
        apiKey: 'AIzaTestPlaceholderKey_000000000000000000',
        fetchFn: rateFailFetch,
      }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
  });

  it('injects non-empty process telemetry digest into Gemini request instructions and omits when empty', () => {
    const withDigest = buildGeminiRequestBody(
      SAMPLE_SNAPSHOT,
      'qa-annotate',
      '帮我检查哪里画歪了',
      '认知摩擦摘要：高频涂改热区 C4(擦除3次)、思考停顿 D5(4.2s)',
    );
    const partsWithDigest = (
      (withDigest.contents as Array<{ parts: Array<{ text?: string }> }>)[0]!.parts[0]!.text ?? ''
    );
    expect(partsWithDigest).toContain('PROCESS TELEMETRY CONTEXT');
    expect(partsWithDigest).toContain('高频涂改热区 C4(擦除3次)');
    expect(partsWithDigest).toContain('Prioritize inspecting and resolving');

    const withoutDigest = buildGeminiRequestBody(
      SAMPLE_SNAPSHOT,
      'qa-annotate',
      '帮我检查',
      '   ',
    );
    const partsClean = (
      (withoutDigest.contents as Array<{ parts: Array<{ text?: string }> }>)[0]!.parts[0]!.text ?? ''
    );
    expect(partsClean).not.toContain('PROCESS TELEMETRY CONTEXT');
  });
});
