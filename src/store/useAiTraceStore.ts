import { create } from 'zustand';
import {
  AiClientError,
  DEFAULT_DEEPSEEK_ENDPOINT,
  analyzeCanvasWithGemini,
  analyzeCanvasWithOpenAiCompatible,
  clearStoredApiKey,
  computeTotalTraceSteps,
  deleteCustomProvider,
  listAllProviders,
  loadActiveProvider,
  loadProviderConfig,
  maskApiKey,
  resolveProviderDescriptor,
  saveActiveProvider,
  saveProviderFullConfig,
  upsertCustomProvider,
  type AiProtocol,
  type AiProviderDescriptor,
  type AiProviderId,
  type AiScanResult,
  type AnalysisMode,
} from '../core/ai/index.ts';
import type { Stroke, ThemeMode } from '../core/canvas/index.ts';
import type { TraceScoreResult } from '../core/evaluation/index.ts';
import {
  buildStrokeGeometrySummary,
  captureGridSnapshot,
} from '../core/vision/index.ts';

export type ScanStatus = 'idle' | 'scanning' | 'success' | 'error';

export interface ScanErrorState {
  readonly code: string;
  readonly message: string;
  readonly needsKeySetup: boolean;
}

export interface TraceSession {
  readonly pageId: string;
  readonly snapshotWidth: number;
  readonly snapshotHeight: number;
  readonly result: AiScanResult;
  readonly baselineStrokeIds: readonly string[];
  readonly createdAt: number;
}

export interface RunScanParams {
  readonly pageId: string;
  readonly strokes: readonly Stroke[];
  readonly width: number;
  readonly height: number;
  readonly theme: ThemeMode;
}

export interface SaveProviderSettingsParams {
  readonly provider: AiProviderId;
  readonly rawKey: string;
  readonly rawModel?: string;
  readonly rawEndpoint?: string;
  readonly supportsVision?: boolean;
  readonly customName?: string;
  readonly customProtocol?: AiProtocol;
  readonly isNewCustom?: boolean;
}

export interface AiTraceStoreState {
  readonly providersList: readonly AiProviderDescriptor[];
  readonly activeProvider: AiProviderId;
  readonly activeProviderLabel: string;
  readonly protocol: AiProtocol;
  readonly analysisMode: AnalysisMode;
  readonly hasApiKey: boolean;
  readonly isConfigured: boolean;
  readonly maskedApiKey: string;
  readonly model: string;
  readonly endpoint: string;
  readonly supportsVision: boolean;
  readonly userPrompt: string;

  readonly isSettingsOpen: boolean;
  readonly settingsTargetProvider: AiProviderId | null;
  readonly scanStatus: ScanStatus;
  readonly scanError: ScanErrorState | null;

  readonly sessionsByPage: Readonly<Record<string, TraceSession>>;
  readonly traceVisible: boolean;
  readonly traceOpacity: number;
  readonly isPlaying: boolean;
  readonly currentStepIndex: number;
  readonly playbackRevision: number;
  readonly isDiagnosisExpanded: boolean;
  readonly practiceModeEnabled: boolean;
  readonly highlightDeviations: boolean;
  readonly deviationThresholdPx: number;
  readonly evaluationResult: TraceScoreResult | null;

  setAnalysisMode: (mode: AnalysisMode) => void;
  setActiveProvider: (provider: AiProviderId) => void;
  setUserPrompt: (prompt: string) => void;

  openSettings: (targetProvider?: AiProviderId) => void;
  closeSettings: () => void;
  saveProviderSettings: (params: SaveProviderSettingsParams) => AiProviderId;
  removeStoredApiKey: (provider?: AiProviderId) => void;
  removeCustomProvider: (providerId: AiProviderId) => void;
  refreshKeyState: () => void;

  runScan: (params: RunScanParams) => Promise<void>;
  loadDemoTrace: (params: {
    pageId: string;
    width: number;
    height: number;
    baselineStrokeIds?: readonly string[];
  }) => void;
  cancelScan: () => void;
  dismissError: () => void;
  clearPageTrace: (pageId: string) => void;

  setTraceVisible: (visible: boolean) => void;
  toggleTraceVisible: () => void;
  setTraceOpacity: (opacity: number) => void;
  setDiagnosisExpanded: (expanded: boolean) => void;
  setPracticeModeEnabled: (enabled: boolean) => void;
  togglePracticeMode: () => void;
  setHighlightDeviations: (highlight: boolean) => void;
  toggleHighlightDeviations: () => void;
  setEvaluationResult: (result: TraceScoreResult | null) => void;
  resetPracticeBaseline: (pageId: string, currentStrokeIds: readonly string[]) => void;

  play: (totalSteps: number) => void;
  pause: () => void;
  togglePlay: (totalSteps: number) => void;
  replay: () => void;
  jumpToStep: (stepIndex: number, autoPlay?: boolean) => void;
  advanceStep: (totalSteps: number) => void;
  prevStep: () => void;
  nextStep: (totalSteps: number) => void;
  resetPlaybackForPage: (pageId: string) => void;
}

let activeScanController: AbortController | null = null;

function readProviderSummary(provider: AiProviderId) {
  const cfg = loadProviderConfig(provider);
  return {
    providersList: listAllProviders(),
    activeProvider: cfg.provider,
    activeProviderLabel: cfg.descriptor.shortName,
    protocol: cfg.descriptor.protocol,
    hasApiKey: cfg.apiKey.length > 0,
    isConfigured: cfg.isConfigured,
    maskedApiKey: cfg.apiKey ? maskApiKey(cfg.apiKey) : '',
    model: cfg.model,
    endpoint: cfg.endpoint || DEFAULT_DEEPSEEK_ENDPOINT,
    supportsVision: cfg.supportsVision,
  };
}

const initialProvider = loadActiveProvider();
const initialSummary = readProviderSummary(initialProvider);

export const useAiTraceStore = create<AiTraceStoreState>((set, get) => ({
  providersList: initialSummary.providersList,
  activeProvider: initialSummary.activeProvider,
  activeProviderLabel: initialSummary.activeProviderLabel,
  protocol: initialSummary.protocol,
  analysisMode: 'qa-annotate',
  hasApiKey: initialSummary.hasApiKey,
  isConfigured: initialSummary.isConfigured,
  maskedApiKey: initialSummary.maskedApiKey,
  model: initialSummary.model,
  endpoint: initialSummary.endpoint,
  supportsVision: initialSummary.supportsVision,
  userPrompt: '',

  isSettingsOpen: false,
  settingsTargetProvider: null,
  scanStatus: 'idle',
  scanError: null,

  sessionsByPage: {},
  traceVisible: true,
  traceOpacity: 88,
  isPlaying: false,
  currentStepIndex: 0,
  playbackRevision: 0,
  isDiagnosisExpanded: true,
  practiceModeEnabled: false,
  highlightDeviations: false,
  deviationThresholdPx: 18,
  evaluationResult: null,

  setAnalysisMode: (analysisMode) => set({ analysisMode }),

  setActiveProvider: (provider) => {
    saveActiveProvider(provider);
    set({
      ...readProviderSummary(provider),
      scanError: null,
    });
  },

  setUserPrompt: (userPrompt) => set({ userPrompt }),

  openSettings: (targetProvider) =>
    set({
      isSettingsOpen: true,
      settingsTargetProvider: targetProvider ?? null,
    }),

  closeSettings: () =>
    set({
      isSettingsOpen: false,
      settingsTargetProvider: null,
    }),

  saveProviderSettings: ({
    provider,
    rawKey,
    rawModel,
    rawEndpoint,
    supportsVision,
    customName,
    customProtocol,
    isNewCustom,
  }) => {
    let resolvedProviderId = provider;

    if (isNewCustom || resolveProviderDescriptor(provider).isCustom) {
      const existing = isNewCustom ? undefined : resolveProviderDescriptor(provider);
      const customDesc = upsertCustomProvider({
        ...(existing?.isCustom ? { id: existing.id } : {}),
        name: customName ?? existing?.name ?? '自定义服务商',
        protocol: customProtocol ?? existing?.protocol ?? 'openai-compatible',
        endpoint: rawEndpoint ?? existing?.defaultEndpoint ?? DEFAULT_DEEPSEEK_ENDPOINT,
        model: rawModel ?? existing?.defaultModel ?? 'gpt-4o',
        supportsVision: supportsVision ?? existing?.defaultSupportsVision ?? true,
      });
      resolvedProviderId = customDesc.id;
    }

    saveProviderFullConfig({
      provider: resolvedProviderId,
      rawKey,
      ...(rawModel !== undefined ? { rawModel } : {}),
      ...(rawEndpoint !== undefined ? { rawEndpoint } : {}),
      ...(supportsVision !== undefined ? { supportsVision } : {}),
    });

    saveActiveProvider(resolvedProviderId);

    set({
      ...readProviderSummary(resolvedProviderId),
      isSettingsOpen: false,
      settingsTargetProvider: null,
      scanError: null,
    });

    return resolvedProviderId;
  },

  removeStoredApiKey: (provider) => {
    const targetProvider = provider ?? get().activeProvider;
    clearStoredApiKey(targetProvider);
    set(readProviderSummary(get().activeProvider));
  },

  removeCustomProvider: (providerId) => {
    deleteCustomProvider(providerId);
    const nextActive = loadActiveProvider();
    set(readProviderSummary(nextActive));
  },

  refreshKeyState: () => {
    set(readProviderSummary(get().activeProvider));
  },

  runScan: async ({ pageId, strokes, width, height, theme }) => {
    const provider = get().activeProvider;
    const cfg = loadProviderConfig(provider);

    if (!cfg.isConfigured) {
      set({
        scanStatus: 'error',
        scanError: {
          code: 'MISSING_API_KEY',
          message: `请先在 API 设置中配置 ${cfg.descriptor.name} 的 API Key。`,
          needsKeySetup: true,
        },
        isSettingsOpen: true,
        settingsTargetProvider: provider,
      });
      return;
    }

    if (strokes.length === 0) {
      set({
        scanStatus: 'error',
        scanError: {
          code: 'EMPTY_CANVAS',
          message: '当前画布为空，请先绘制图形或书写题目后再点击“AI 扫描”。',
          needsKeySetup: false,
        },
      });
      return;
    }

    if (activeScanController) {
      activeScanController.abort();
    }
    const controller = new AbortController();
    activeScanController = controller;

    const mode = get().analysisMode;
    const userPrompt = get().userPrompt;

    set({
      scanStatus: 'scanning',
      scanError: null,
    });

    try {
      let result: AiScanResult;

      if (cfg.descriptor.protocol === 'gemini-native') {
        const snapshot = captureGridSnapshot({
          width,
          height,
          strokes,
          theme,
        });
        result = await analyzeCanvasWithGemini({
          providerId: cfg.provider,
          providerLabel: cfg.descriptor.shortName,
          endpointBase: cfg.endpoint,
          snapshot,
          mode,
          userPrompt,
          apiKey: cfg.apiKey,
          model: cfg.model,
          signal: controller.signal,
        });
      } else if (cfg.supportsVision) {
        const snapshot = captureGridSnapshot({
          width,
          height,
          strokes,
          theme,
        });
        result = await analyzeCanvasWithOpenAiCompatible({
          providerId: cfg.provider,
          providerLabel: cfg.descriptor.shortName,
          snapshot,
          supportsVision: true,
          userPrompt,
          mode,
          apiKey: cfg.apiKey,
          endpoint: cfg.endpoint,
          model: cfg.model,
          signal: controller.signal,
        });
      } else {
        const summary = buildStrokeGeometrySummary({
          strokes,
          width,
          height,
          userPrompt,
        });
        result = await analyzeCanvasWithOpenAiCompatible({
          providerId: cfg.provider,
          providerLabel: cfg.descriptor.shortName,
          summary,
          supportsVision: false,
          userPrompt,
          mode,
          apiKey: cfg.apiKey,
          endpoint: cfg.endpoint,
          model: cfg.model,
          signal: controller.signal,
        });
      }

      if (activeScanController !== controller) {
        return;
      }

      const session: TraceSession = {
        pageId,
        snapshotWidth: Math.max(1, Math.round(width)),
        snapshotHeight: Math.max(1, Math.round(height)),
        result,
        baselineStrokeIds: strokes.map((s) => s.id),
        createdAt: Date.now(),
      };

      set((state) => ({
        scanStatus: 'success',
        scanError: null,
        sessionsByPage: {
          ...state.sessionsByPage,
          [pageId]: session,
        },
        traceVisible: true,
        isPlaying: true,
        currentStepIndex: 0,
        playbackRevision: state.playbackRevision + 1,
        isDiagnosisExpanded: true,
        highlightDeviations: false,
        evaluationResult: null,
      }));
    } catch (error: unknown) {
      if (activeScanController !== controller) {
        return;
      }

      if (error instanceof AiClientError) {
        if (error.code === 'ABORTED') {
          set({ scanStatus: 'idle', scanError: null });
          return;
        }
        const needsKeySetup =
          error.code === 'MISSING_API_KEY' ||
          error.code === 'INVALID_API_KEY' ||
          error.code === 'INVALID_ENDPOINT' ||
          error.code === 'UNAUTHORIZED';

        set({
          scanStatus: 'error',
          scanError: {
            code: error.code,
            message: error.message,
            needsKeySetup,
          },
        });
        return;
      }

      set({
        scanStatus: 'error',
        scanError: {
          code: 'UNKNOWN_ERROR',
          message: error instanceof Error ? error.message : 'AI 扫描发生未知错误',
          needsKeySetup: false,
        },
      });
    } finally {
      if (activeScanController === controller) {
        activeScanController = null;
      }
    }
  },

  cancelScan: () => {
    if (activeScanController) {
      activeScanController.abort();
      activeScanController = null;
    }
    set({ scanStatus: 'idle', scanError: null });
  },

  loadDemoTrace: ({ pageId, width, height, baselineStrokeIds = [] }) => {
    const w = Math.max(320, Math.round(width));
    const h = Math.max(320, Math.round(height));
    const cx = Math.round(w * 0.44);
    const cy = Math.round(h * 0.46);
    const rx = Math.round(Math.min(w, h) * 0.2);
    const ry = Math.round(Math.min(w, h) * 0.16);
    const mode = get().analysisMode;
    const provider = get().activeProvider;
    const providerLabel = get().activeProviderLabel;

    let result: AiScanResult;
    if (mode === 'qa-annotate') {
      result = {
        provider,
        providerLabel,
        mode,
        model: `${get().model} (离线演示)`,
        diagnosis:
          '【通用问答与标注演示】已通过引线与文字标签在原图旁空白处添加批注（未重描原画），点击右侧“确认写入笔记”即可合并保存为永久笔记。',
        tracePaths: [
          {
            id: 'demo-qa-1',
            d: `M ${cx} ${cy - ry + 15} L ${cx + rx + 40} ${cy - ry - 30}`,
            stepLabel: '引出顶部结构标注引线',
            color: '#10b981',
          },
          {
            id: 'demo-qa-2',
            d: `M ${cx + rx - 15} ${cy} L ${cx + rx + 55} ${cy}`,
            stepLabel: '引出表层结构标注引线',
            color: '#10b981',
          },
          {
            id: 'demo-qa-3',
            d: `M ${cx - 10} ${cy + 25} L ${cx + rx + 45} ${cy + ry + 20}`,
            stepLabel: '引出核心结构标注引线',
            color: '#10b981',
          },
        ],
        traceLabels: [
          {
            id: 'demo-qa-lbl-1',
            text: '果蒂 / 顶部',
            x: cx + rx + 95,
            y: cy - ry - 32,
            color: '#10b981',
            fontSize: 18,
            stepIndex: 0,
          },
          {
            id: 'demo-qa-lbl-2',
            text: '外层轮廓',
            x: cx + rx + 105,
            y: cy,
            color: '#10b981',
            fontSize: 18,
            stepIndex: 1,
          },
          {
            id: 'demo-qa-lbl-3',
            text: '主体核心',
            x: cx + rx + 95,
            y: cy + ry + 22,
            color: '#10b981',
            fontSize: 18,
            stepIndex: 2,
          },
        ],
      };
    } else if (mode === 'art-redline') {
      result = {
        provider,
        providerLabel,
        mode,
        model: `${get().model} (离线演示)`,
        diagnosis:
          '【结构红线演示】仅在需要调整的部位绘制新增中心轴与修正轮廓线，并附上文字说明，未重描已有正确笔迹。',
        tracePaths: [
          {
            id: 'demo-art-1',
            d: `M ${cx} ${cy - ry - 40} L ${cx} ${cy + ry + 40}`,
            stepLabel: '标出垂直中心对称轴',
          },
          {
            id: 'demo-art-2',
            d: `M ${cx - rx} ${cy - ry * 0.35} Q ${cx} ${cy - ry * 1.15} ${cx + rx} ${cy - ry * 0.35}`,
            stepLabel: '提示顶部建议弧线',
          },
        ],
        traceLabels: [
          {
            id: 'demo-art-lbl-1',
            text: '中心轴基准',
            x: cx,
            y: cy - ry - 58,
            color: '#f43f5e',
            fontSize: 17,
            stepIndex: 0,
          },
          {
            id: 'demo-art-lbl-2',
            text: '顶部可再饱满些',
            x: cx + rx + 35,
            y: cy - ry * 0.65,
            color: '#f43f5e',
            fontSize: 16,
            stepIndex: 1,
          },
        ],
      };
    } else {
      result = {
        provider,
        providerLabel,
        mode,
        model: `${get().model} (离线演示)`,
        diagnosis:
          '【理科辅助线演示】在 C4–G7 区域仅补充新增垂线 CD 与直角标注，方便对照求解并写入笔记。',
        tracePaths: [
          {
            id: 'demo-stem-1',
            d: `M ${cx} ${cy - ry} L ${cx} ${cy + ry}`,
            stepLabel: '作底边垂线 CD（新增辅助线）',
          },
          {
            id: 'demo-stem-2',
            d: `M ${cx} ${cy + ry - 18} L ${cx + 18} ${cy + ry - 18} L ${cx + 18} ${cy + ry}`,
            stepLabel: '标出直角符号',
          },
        ],
        traceLabels: [
          {
            id: 'demo-stem-lbl-1',
            text: 'h (高线)',
            x: cx - 42,
            y: cy,
            color: '#06b6d4',
            fontSize: 18,
            stepIndex: 0,
          },
          {
            id: 'demo-stem-lbl-2',
            text: '90°',
            x: cx + 38,
            y: cy + ry - 26,
            color: '#06b6d4',
            fontSize: 16,
            stepIndex: 1,
          },
        ],
      };
    }

    const session: TraceSession = {
      pageId,
      snapshotWidth: w,
      snapshotHeight: h,
      result,
      baselineStrokeIds: [...baselineStrokeIds],
      createdAt: Date.now(),
    };

    set((state) => ({
      scanStatus: 'success',
      scanError: null,
      isSettingsOpen: false,
      settingsTargetProvider: null,
      sessionsByPage: {
        ...state.sessionsByPage,
        [pageId]: session,
      },
      traceVisible: true,
      isPlaying: true,
      currentStepIndex: 0,
      playbackRevision: state.playbackRevision + 1,
      isDiagnosisExpanded: true,
      highlightDeviations: false,
      evaluationResult: null,
    }));
  },

  dismissError: () => set({ scanError: null, scanStatus: 'idle' }),

  clearPageTrace: (pageId) =>
    set((state) => {
      const nextSessions = { ...state.sessionsByPage };
      delete nextSessions[pageId];
      return {
        sessionsByPage: nextSessions,
        isPlaying: false,
        currentStepIndex: 0,
        scanStatus: 'idle',
        highlightDeviations: false,
        evaluationResult: null,
      };
    }),

  setTraceVisible: (traceVisible) => set({ traceVisible }),

  toggleTraceVisible: () =>
    set((state) => ({
      traceVisible: !state.traceVisible,
    })),

  setTraceOpacity: (opacity) =>
    set({
      traceOpacity: Math.max(0, Math.min(100, opacity)),
    }),

  setDiagnosisExpanded: (isDiagnosisExpanded) => set({ isDiagnosisExpanded }),

  setPracticeModeEnabled: (practiceModeEnabled) =>
    set((state) => ({
      practiceModeEnabled,
      highlightDeviations: practiceModeEnabled ? state.highlightDeviations : false,
    })),

  togglePracticeMode: () =>
    set((state) => {
      const next = !state.practiceModeEnabled;
      return {
        practiceModeEnabled: next,
        highlightDeviations: next ? state.highlightDeviations : false,
      };
    }),

  setHighlightDeviations: (highlightDeviations) => set({ highlightDeviations }),

  toggleHighlightDeviations: () =>
    set((state) => ({
      highlightDeviations: !state.highlightDeviations,
    })),

  setEvaluationResult: (evaluationResult) => set({ evaluationResult }),

  resetPracticeBaseline: (pageId, currentStrokeIds) =>
    set((state) => {
      const session = state.sessionsByPage[pageId];
      if (!session) return state;
      return {
        sessionsByPage: {
          ...state.sessionsByPage,
          [pageId]: {
            ...session,
            baselineStrokeIds: [...currentStrokeIds],
          },
        },
        highlightDeviations: false,
        evaluationResult: null,
      };
    }),

  play: (totalSteps) => {
    if (totalSteps <= 0) return;
    set((state) => {
      const finished = state.currentStepIndex >= totalSteps;
      return {
        traceVisible: true,
        isPlaying: true,
        currentStepIndex: finished ? 0 : state.currentStepIndex,
        playbackRevision: finished ? state.playbackRevision + 1 : state.playbackRevision,
      };
    });
  },

  pause: () => set({ isPlaying: false }),

  togglePlay: (totalSteps) => {
    const state = get();
    if (state.isPlaying) {
      state.pause();
    } else {
      state.play(totalSteps);
    }
  },

  replay: () =>
    set((state) => ({
      traceVisible: true,
      isPlaying: true,
      currentStepIndex: 0,
      playbackRevision: state.playbackRevision + 1,
    })),

  jumpToStep: (stepIndex, autoPlay = false) =>
    set((state) => ({
      traceVisible: true,
      currentStepIndex: Math.max(0, stepIndex),
      isPlaying: autoPlay,
      playbackRevision: state.playbackRevision + 1,
    })),

  advanceStep: (totalSteps) =>
    set((state) => {
      const next = state.currentStepIndex + 1;
      if (next >= totalSteps) {
        return {
          currentStepIndex: totalSteps,
          isPlaying: false,
        };
      }
      return {
        currentStepIndex: next,
      };
    }),

  prevStep: () =>
    set((state) => ({
      traceVisible: true,
      isPlaying: false,
      currentStepIndex: Math.max(0, state.currentStepIndex - 1),
      playbackRevision: state.playbackRevision + 1,
    })),

  nextStep: (totalSteps) =>
    set((state) => ({
      traceVisible: true,
      isPlaying: false,
      currentStepIndex: Math.min(totalSteps, state.currentStepIndex + 1),
      playbackRevision: state.playbackRevision + 1,
    })),

  resetPlaybackForPage: (pageId) =>
    set((state) => {
      const session = state.sessionsByPage[pageId];
      const total = session
        ? computeTotalTraceSteps(session.result.tracePaths, session.result.traceLabels)
        : 0;
      return {
        isPlaying: false,
        currentStepIndex: total,
        playbackRevision: state.playbackRevision + 1,
      };
    }),
}));
