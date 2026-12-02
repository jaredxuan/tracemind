import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeStrokeBoundingBox } from '../../core/canvas/eraser.ts';
import type { Stroke } from '../../core/canvas/types.ts';
import {
  DEFAULT_GEMINI_MODEL,
  loadProviderConfig,
  loadStoredModel,
} from '../../core/ai/index.ts';
import { loadTraceUiPrefs } from '../traceStoreHelpers.ts';
import { useAiTraceStore } from '../useAiTraceStore.ts';

function makeStorageMock(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => Array.from(store.keys())[index] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
}

function makeSampleStroke(pageId: string): Stroke {
  const points = [
    { x: 40, y: 40, pressure: 0.5, t: 0 },
    { x: 160, y: 120, pressure: 0.6, t: 16 },
  ];
  return {
    id: `stroke-${pageId}`,
    pageId,
    points,
    style: { tool: 'pen', color: '#18181b', size: 4, opacity: 1 },
    bbox: computeStrokeBoundingBox(points, 4),
    createdAt: 100,
  };
}

describe('useAiTraceStore concurrent page-switch safety', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorageMock());
    useAiTraceStore.getState().saveProviderSettings({
      provider: 'deepseek',
      rawKey: 'sk-test-placeholder-0000000000000000',
      rawModel: 'deepseek-chat',
      supportsVision: false,
    });
  });

  afterEach(() => {
    useAiTraceStore.getState().cancelScan();
    vi.unstubAllGlobals();
  });

  it('stores finished scan into origin page without overwriting activePageId when user switched pages mid-scan', async () => {
    let resolveFetch!: (response: Response) => void;
    const fetchMock = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    // Start on page-a and seed a finished state / practice evaluation on page-b
    useAiTraceStore.getState().syncActivePage('page-a');
    const scanPromise = useAiTraceStore.getState().runScan({
      pageId: 'page-a',
      strokes: [makeSampleStroke('page-a')],
      width: 1000,
      height: 800,
      theme: 'light',
    });

    // While fetch for page-a is in flight, user switches to page-b and enables practice mode
    useAiTraceStore.getState().syncActivePage('page-b');
    useAiTraceStore.getState().setPracticeModeEnabled(true);
    expect(useAiTraceStore.getState().activePageId).toBe('page-b');

    resolveFetch(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  diagnosis: '页面 A 扫描完成',
                  tracePaths: [{ d: 'M 40 40 L 200 180', stepLabel: '引线' }],
                  traceLabels: [
                    { text: '答案', x: 220, y: 180, color: '#10b981', fontSize: 18, stepIndex: 0 },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    await scanPromise;

    const afterScan = useAiTraceStore.getState();
    // Active page must remain page-b, and page-b practice mode must remain untouched
    expect(afterScan.activePageId).toBe('page-b');
    expect(afterScan.practiceModeEnabled).toBe(true);
    expect(afterScan.isPlaying).toBe(false);
    // Page-a still receives its scan session cleanly for when user switches back
    expect(afterScan.sessionsByPage['page-a']?.result.diagnosis).toBe('页面 A 扫描完成');

    // Clearing background page-a trace must not reset active page-b playback or practice state
    afterScan.clearPageTrace('page-a');
    expect(useAiTraceStore.getState().sessionsByPage['page-a']).toBeUndefined();
    expect(useAiTraceStore.getState().practiceModeEnabled).toBe(true);

    // Switching back to page-a after clear reflects empty session cleanly
    useAiTraceStore.getState().syncActivePage('page-a');
    expect(useAiTraceStore.getState().activePageId).toBe('page-a');
  });

  it('tracks hovered/pinned step linkage, loupe/vector toggles, and manual spatial drag offsets', () => {
    const store = useAiTraceStore.getState();
    store.syncActivePage('page-spatial');
    store.loadDemoTrace({ pageId: 'page-spatial', width: 1280, height: 720 });

    expect(useAiTraceStore.getState().magnifierEnabled).toBe(true);
    expect(useAiTraceStore.getState().vectorOverlayVisible).toBe(true);

    store.setHoveredStepIndex(1);
    expect(useAiTraceStore.getState().hoveredStepIndex).toBe(1);

    store.setPinnedStepIndex(2);
    expect(useAiTraceStore.getState().pinnedStepIndex).toBe(2);

    store.toggleMagnifierEnabled();
    store.toggleVectorOverlay();
    expect(useAiTraceStore.getState().magnifierEnabled).toBe(false);
    expect(useAiTraceStore.getState().vectorOverlayVisible).toBe(false);

    store.setAnchorOffset('anchor-1', 24, -14);
    store.setVectorLayerOffset(18, 9);
    const updatedSession = useAiTraceStore.getState().sessionsByPage['page-spatial'];
    expect(updatedSession?.anchorOffsets?.['anchor-1']).toEqual({ dx: 24, dy: -14 });
    expect(updatedSession?.vectorLayerOffset).toEqual({ dx: 18, dy: 9 });

    store.resetSessionOffsets();
    const resetSession = useAiTraceStore.getState().sessionsByPage['page-spatial'];
    expect(resetSession?.anchorOffsets).toEqual({});
    expect(resetSession?.vectorLayerOffset).toEqual({ dx: 0, dy: 0 });

    store.toggleMagnifierEnabled();
    store.toggleVectorOverlay();
    store.clearPageTrace('page-spatial');
  });

  it('heals corrupted fractional traceOpacity prefs and legacy gemini-3.8-flash model caches', () => {
    localStorage.setItem(
      'tracemind.trace.uiPrefs.v1',
      JSON.stringify({ traceOpacity: 0.45 }),
    );
    expect(loadTraceUiPrefs().traceOpacity).toBe(45);

    localStorage.setItem('tracemind.gemini.model', 'gemini-3.8-flash');
    expect(loadStoredModel('gemini')).toBe(DEFAULT_GEMINI_MODEL);
    expect(loadProviderConfig('gemini').model).toBe(DEFAULT_GEMINI_MODEL);
  });

  it('blocks text-only providers whenever referenceImages exist even if user strokes also exist', async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchSpy);

    const store = useAiTraceStore.getState();
    store.saveProviderSettings({
      provider: 'deepseek',
      rawKey: 'sk-test-placeholder-0000000000000000',
      rawModel: 'deepseek-chat',
      supportsVision: false,
    });
    store.syncActivePage('page-mixed-img');

    await store.runScan({
      pageId: 'page-mixed-img',
      strokes: [makeSampleStroke('page-mixed-img')],
      referenceImages: [
        {
          id: 'img-1',
          dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          naturalWidth: 800,
          naturalHeight: 600,
          x: 40,
          y: 40,
          width: 400,
          height: 300,
          opacity: 0.95,
          importedAt: 1000,
        },
      ],
      width: 1280,
      height: 720,
      theme: 'light',
    });

    const after = useAiTraceStore.getState();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(after.scanStatus).toBe('error');
    expect(after.scanError?.code).toBe('VISION_REQUIRED');
    expect(after.scanError?.needsKeySetup).toBe(true);
    expect(after.scanError?.message).toContain('纯文本模式');
  });

  it('supports multi-turn follow-up context preservation, step prefill, and explicit new-scan overwrite', async () => {
    const store = useAiTraceStore.getState();
    store.saveProviderSettings({
      provider: 'deepseek',
      rawKey: 'sk-test-placeholder-0000000000000000',
      rawModel: 'deepseek-chat',
      supportsVision: false,
    });
    store.syncActivePage('page-followup');

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    diagnosis: '首轮诊断：过 A 向底边 BC 作垂足 H。',
                    traceAnchors: [
                      {
                        number: 1,
                        x: 420,
                        y: 360,
                        radius: 36,
                        title: '构造垂足 H',
                        detail: '满足 $AH \\perp BC$',
                        stepIndex: 0,
                        tier: 1,
                      },
                    ],
                    tracePaths: [],
                    traceLabels: [],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    diagnosis: '追问回答：因为高线定义为过顶点垂直于对边，即 $AH \\perp BC$。',
                    traceAnchors: [],
                    tracePaths: [],
                    traceLabels: [],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    diagnosis: '全新扫描结果：重置辅助线分析。',
                    traceAnchors: [
                      {
                        number: 1,
                        x: 500,
                        y: 400,
                        radius: 32,
                        title: '新锚点',
                        detail: '新分析步骤',
                        stepIndex: 0,
                        tier: 1,
                      },
                    ],
                    tracePaths: [],
                    traceLabels: [],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    // 1. Initial scan
    await store.runScan({
      pageId: 'page-followup',
      strokes: [makeSampleStroke('page-followup')],
      width: 1280,
      height: 720,
      theme: 'light',
      userPromptOverride: '如何作高线？',
      intent: 'new-scan',
    });

    const firstSession = useAiTraceStore.getState().sessionsByPage['page-followup'];
    expect(firstSession?.result.traceAnchors).toHaveLength(1);
    expect(firstSession?.followUpHistory).toEqual([]);

    // 2. Quick step follow-up prefill + conversational follow-up returning empty overlays preserves existing anchors
    useAiTraceStore.getState().prefillStepFollowUp({
      number: 1,
      stepIndex: 0,
      title: '构造垂足 H',
    });
    expect(useAiTraceStore.getState().userPrompt).toContain('①');
    expect(useAiTraceStore.getState().pinnedStepIndex).toBe(0);

    await useAiTraceStore.getState().runScan({
      pageId: 'page-followup',
      strokes: [makeSampleStroke('page-followup')],
      width: 1280,
      height: 720,
      theme: 'light',
      intent: 'follow-up',
    });

    const secondReqBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(secondReqBody.messages.some((m) => m.content.includes('首轮诊断'))).toBe(true);
    expect(secondReqBody.messages.some((m) => m.content.includes('① 构造垂足 H'))).toBe(true);

    const afterFollowUp = useAiTraceStore.getState().sessionsByPage['page-followup'];
    expect(afterFollowUp?.result.traceAnchors).toHaveLength(1);
    expect(afterFollowUp?.result.traceAnchors?.[0]?.title).toBe('构造垂足 H');
    expect(afterFollowUp?.followUpHistory).toHaveLength(2);
    expect(useAiTraceStore.getState().userPrompt).toBe('');

    // 3. Explicit new-scan resets old followUpHistory cleanly
    await useAiTraceStore.getState().runScan({
      pageId: 'page-followup',
      strokes: [makeSampleStroke('page-followup')],
      width: 1280,
      height: 720,
      theme: 'light',
      userPromptOverride: '重画一套辅助线',
      intent: 'new-scan',
    });
    const afterRescan = useAiTraceStore.getState().sessionsByPage['page-followup'];
    expect(afterRescan?.result.diagnosis).toContain('全新扫描结果');
    expect(afterRescan?.result.traceAnchors?.[0]?.title).toBe('新锚点');
    expect(afterRescan?.followUpHistory).toEqual([]);
  });
});
