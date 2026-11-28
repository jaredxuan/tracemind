import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeStrokeBoundingBox } from '../../core/canvas/eraser.ts';
import type { Stroke } from '../../core/canvas/types.ts';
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
});
