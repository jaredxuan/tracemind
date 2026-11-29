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
  type ProviderConfigSnapshot,
} from '../core/ai/index.ts';
import type { Stroke, ThemeMode } from '../core/canvas/index.ts';
import type { TraceScoreResult } from '../core/evaluation/index.ts';
import {
  buildStrokeGeometrySummary,
  captureGridSnapshot,
} from '../core/vision/index.ts';
import { useTelemetryStore } from './useTelemetryStore.ts';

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
  readonly includeTelemetryDigest?: boolean;
  readonly telemetryDigest?: string;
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

export type TracePlaybackSpeed = 0.5 | 1 | 1.5 | 2;
export type SettingsModalTab = 'ai' | 'canvas';

export interface PagePracticeState {
  readonly practiceModeEnabled: boolean;
  readonly highlightDeviations: boolean;
  readonly evaluationResult: TraceScoreResult | null;
}

const DEFAULT_PAGE_PRACTICE_STATE: PagePracticeState = {
  practiceModeEnabled: false,
  highlightDeviations: false,
  evaluationResult: null,
};

const TRACE_UI_PREFS_STORAGE_KEY = 'tracemind.trace.uiPrefs.v1';

interface StoredTraceUiPrefs {
  readonly traceOpacity?: number;
  readonly tracePlaybackSpeed?: TracePlaybackSpeed;
  readonly deviationThresholdPx?: number;
}

function loadTraceUiPrefs(): Required<StoredTraceUiPrefs> {
  const defaults: Required<StoredTraceUiPrefs> = {
    traceOpacity: 88,
    tracePlaybackSpeed: 1,
    deviationThresholdPx: 18,
  };
  if (typeof window === 'undefined') {
    return defaults;
  }
  try {
    const raw = window.localStorage?.getItem(TRACE_UI_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as StoredTraceUiPrefs;
    const speed = parsed.tracePlaybackSpeed;
    return {
      traceOpacity:
        typeof parsed.traceOpacity === 'number' && Number.isFinite(parsed.traceOpacity)
          ? Math.max(0, Math.min(100, parsed.traceOpacity))
          : defaults.traceOpacity,
      tracePlaybackSpeed:
        speed === 0.5 || speed === 1 || speed === 1.5 || speed === 2
          ? speed
          : defaults.tracePlaybackSpeed,
      deviationThresholdPx:
        typeof parsed.deviationThresholdPx === 'number' &&
        Number.isFinite(parsed.deviationThresholdPx)
          ? Math.max(8, Math.min(40, Math.round(parsed.deviationThresholdPx)))
          : defaults.deviationThresholdPx,
    };
  } catch {
    return defaults;
  }
}

function saveTraceUiPrefs(prefs: StoredTraceUiPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(TRACE_UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or restricted context
  }
}

export interface AiTraceStoreState {
  readonly providersList: readonly AiProviderDescriptor[];
  readonly providerConfigs: Readonly<Record<string, ProviderConfigSnapshot>>;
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
  readonly settingsTab: SettingsModalTab;
  readonly settingsTargetProvider: AiProviderId | null;
  readonly scanStatus: ScanStatus;
  readonly scanError: ScanErrorState | null;

  readonly activePageId: string;
  readonly sessionsByPage: Readonly<Record<string, TraceSession>>;
  readonly practiceByPage: Readonly<Record<string, PagePracticeState>>;
  readonly traceVisible: boolean;
  readonly traceOpacity: number;
  readonly tracePlaybackSpeed: TracePlaybackSpeed;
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

  openSettings: (targetProvider?: AiProviderId, tab?: SettingsModalTab) => void;
  setSettingsTab: (tab: SettingsModalTab) => void;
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
  removePageData: (pageId: string, nextActivePageId: string) => void;
  syncActivePage: (pageId: string) => void;

  setTraceVisible: (visible: boolean) => void;
  toggleTraceVisible: () => void;
  setTraceOpacity: (opacity: number) => void;
  setTracePlaybackSpeed: (speed: TracePlaybackSpeed) => void;
  setDeviationThresholdPx: (thresholdPx: number) => void;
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
  const providersList = listAllProviders();
  const providerConfigs: Record<string, ProviderConfigSnapshot> = {};
  for (const item of providersList) {
    providerConfigs[item.id] = loadProviderConfig(item.id);
  }
  const cfg = providerConfigs[provider] ?? loadProviderConfig(provider);
  return {
    providersList,
    providerConfigs,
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
const initialTracePrefs = loadTraceUiPrefs();

function buildSessionCommitState(
  state: AiTraceStoreState,
  session: TraceSession,
  closeSettings = false,
): Partial<AiTraceStoreState> {
  const { pageId } = session;
  const nextSessions = {
    ...state.sessionsByPage,
    [pageId]: session,
  };
  const nextPracticeByPage = {
    ...state.practiceByPage,
    [pageId]: {
      practiceModeEnabled:
        state.practiceByPage[pageId]?.practiceModeEnabled ?? false,
      highlightDeviations: false,
      evaluationResult: null,
    },
  };
  const settingsReset = closeSettings
    ? { isSettingsOpen: false, settingsTargetProvider: null }
    : {};

  // Preserve foreground activePageId/playback if user switched pages while async scan was in flight
  const isTargetPageActive = !state.activePageId || state.activePageId === pageId;
  if (!isTargetPageActive) {
    return {
      ...settingsReset,
      scanStatus: 'success',
      scanError: null,
      sessionsByPage: nextSessions,
      practiceByPage: nextPracticeByPage,
    };
  }

  return {
    ...settingsReset,
    scanStatus: 'success',
    scanError: null,
    activePageId: pageId,
    sessionsByPage: nextSessions,
    practiceByPage: nextPracticeByPage,
    traceVisible: true,
    isPlaying: true,
    currentStepIndex: 0,
    playbackRevision: state.playbackRevision + 1,
    isDiagnosisExpanded: true,
    highlightDeviations: false,
    evaluationResult: null,
  };
}

export const useAiTraceStore = create<AiTraceStoreState>((set, get) => ({
  providersList: initialSummary.providersList,
  providerConfigs: initialSummary.providerConfigs,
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
  settingsTab: 'ai',
  settingsTargetProvider: null,
  scanStatus: 'idle',
  scanError: null,

  activePageId: '',
  sessionsByPage: {},
  practiceByPage: {},
  traceVisible: true,
  traceOpacity: initialTracePrefs.traceOpacity,
  tracePlaybackSpeed: initialTracePrefs.tracePlaybackSpeed,
  isPlaying: false,
  currentStepIndex: 0,
  playbackRevision: 0,
  isDiagnosisExpanded: true,
  practiceModeEnabled: false,
  highlightDeviations: false,
  deviationThresholdPx: initialTracePrefs.deviationThresholdPx,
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

  openSettings: (targetProvider, tab = 'ai') =>
    set({
      isSettingsOpen: true,
      settingsTab: tab,
      settingsTargetProvider: targetProvider ?? null,
    }),

  setSettingsTab: (settingsTab) => set({ settingsTab }),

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

  runScan: async ({
    pageId,
    strokes,
    width,
    height,
    theme,
    includeTelemetryDigest,
    telemetryDigest,
  }) => {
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
        settingsTab: 'ai',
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
    const resolvedTelemetryDigest =
      telemetryDigest !== undefined
        ? telemetryDigest.trim()
        : includeTelemetryDigest !== false
          ? useTelemetryStore.getState().compileForPage(pageId).promptDigest
          : '';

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
          ...(resolvedTelemetryDigest ? { telemetryDigest: resolvedTelemetryDigest } : {}),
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
          ...(resolvedTelemetryDigest ? { telemetryDigest: resolvedTelemetryDigest } : {}),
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
          ...(resolvedTelemetryDigest ? { telemetryDigest: resolvedTelemetryDigest } : {}),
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

      set((state) => buildSessionCommitState(state, session));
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
          error.code === 'UNAUTHORIZED' ||
          error.code === 'INSUFFICIENT_BALANCE';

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

    set((state) => buildSessionCommitState(state, session, true));
  },

  dismissError: () => set({ scanError: null, scanStatus: 'idle' }),

  clearPageTrace: (pageId) =>
    set((state) => {
      const nextSessions = { ...state.sessionsByPage };
      delete nextSessions[pageId];
      const nextPractice = { ...state.practiceByPage };
      delete nextPractice[pageId];
      return {
        sessionsByPage: nextSessions,
        practiceByPage: nextPractice,
        ...(state.activePageId === pageId || !state.activePageId
          ? {
              isPlaying: false,
              currentStepIndex: 0,
              scanStatus: 'idle' as const,
              practiceModeEnabled: false,
              highlightDeviations: false,
              evaluationResult: null,
            }
          : {}),
      };
    }),

  removePageData: (pageId, nextActivePageId) =>
    set((state) => {
      const nextSessions = { ...state.sessionsByPage };
      delete nextSessions[pageId];
      const nextPractice = { ...state.practiceByPage };
      delete nextPractice[pageId];
      const nextPagePractice =
        nextPractice[nextActivePageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
      const nextSession = nextSessions[nextActivePageId];
      const total = nextSession
        ? computeTotalTraceSteps(
            nextSession.result.tracePaths,
            nextSession.result.traceLabels,
          )
        : 0;
      return {
        activePageId: nextActivePageId,
        sessionsByPage: nextSessions,
        practiceByPage: nextPractice,
        isPlaying: false,
        currentStepIndex: total,
        playbackRevision: state.playbackRevision + 1,
        practiceModeEnabled: nextPagePractice.practiceModeEnabled,
        highlightDeviations: nextPagePractice.highlightDeviations,
        evaluationResult: nextPagePractice.evaluationResult,
      };
    }),

  syncActivePage: (pageId) =>
    set((state) => {
      if (state.activePageId === pageId) {
        return state;
      }
      const nextPractice = state.practiceByPage[pageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
      const nextSession = state.sessionsByPage[pageId];
      const total = nextSession
        ? computeTotalTraceSteps(
            nextSession.result.tracePaths,
            nextSession.result.traceLabels,
          )
        : 0;
      return {
        activePageId: pageId,
        isPlaying: false,
        currentStepIndex: total,
        playbackRevision: state.playbackRevision + 1,
        practiceModeEnabled: nextPractice.practiceModeEnabled,
        highlightDeviations: nextPractice.highlightDeviations,
        evaluationResult: nextPractice.evaluationResult,
      };
    }),

  setTraceVisible: (traceVisible) => set({ traceVisible }),

  toggleTraceVisible: () =>
    set((state) => ({
      traceVisible: !state.traceVisible,
    })),

  setTraceOpacity: (opacity) => {
    const clamped = Math.max(0, Math.min(100, opacity));
    const state = get();
    saveTraceUiPrefs({
      traceOpacity: clamped,
      tracePlaybackSpeed: state.tracePlaybackSpeed,
      deviationThresholdPx: state.deviationThresholdPx,
    });
    set({ traceOpacity: clamped });
  },

  setTracePlaybackSpeed: (speed) => {
    const state = get();
    saveTraceUiPrefs({
      traceOpacity: state.traceOpacity,
      tracePlaybackSpeed: speed,
      deviationThresholdPx: state.deviationThresholdPx,
    });
    set({ tracePlaybackSpeed: speed });
  },

  setDeviationThresholdPx: (thresholdPx) => {
    const clamped = Math.max(8, Math.min(40, Math.round(thresholdPx)));
    const state = get();
    saveTraceUiPrefs({
      traceOpacity: state.traceOpacity,
      tracePlaybackSpeed: state.tracePlaybackSpeed,
      deviationThresholdPx: clamped,
    });
    set({ deviationThresholdPx: clamped });
  },

  setDiagnosisExpanded: (isDiagnosisExpanded) => set({ isDiagnosisExpanded }),

  setPracticeModeEnabled: (practiceModeEnabled) =>
    set((state) => {
      const nextHighlight = practiceModeEnabled ? state.highlightDeviations : false;
      const pageId = state.activePageId;
      const existing = state.practiceByPage[pageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
      return {
        practiceModeEnabled,
        highlightDeviations: nextHighlight,
        ...(pageId
          ? {
              practiceByPage: {
                ...state.practiceByPage,
                [pageId]: {
                  ...existing,
                  practiceModeEnabled,
                  highlightDeviations: nextHighlight,
                },
              },
            }
          : {}),
      };
    }),

  togglePracticeMode: () => {
    get().setPracticeModeEnabled(!get().practiceModeEnabled);
  },

  setHighlightDeviations: (highlightDeviations) =>
    set((state) => {
      const pageId = state.activePageId;
      const existing = state.practiceByPage[pageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
      return {
        highlightDeviations,
        ...(pageId
          ? {
              practiceByPage: {
                ...state.practiceByPage,
                [pageId]: {
                  ...existing,
                  highlightDeviations,
                },
              },
            }
          : {}),
      };
    }),

  toggleHighlightDeviations: () => {
    get().setHighlightDeviations(!get().highlightDeviations);
  },

  setEvaluationResult: (evaluationResult) =>
    set((state) => {
      const pageId = state.activePageId;
      const existing = state.practiceByPage[pageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
      return {
        evaluationResult,
        ...(pageId
          ? {
              practiceByPage: {
                ...state.practiceByPage,
                [pageId]: {
                  ...existing,
                  evaluationResult,
                },
              },
            }
          : {}),
      };
    }),

  resetPracticeBaseline: (pageId, currentStrokeIds) =>
    set((state) => {
      const session = state.sessionsByPage[pageId];
      if (!session) return state;
      const existing = state.practiceByPage[pageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
      return {
        sessionsByPage: {
          ...state.sessionsByPage,
          [pageId]: {
            ...session,
            baselineStrokeIds: [...currentStrokeIds],
          },
        },
        practiceByPage: {
          ...state.practiceByPage,
          [pageId]: {
            ...existing,
            highlightDeviations: false,
            evaluationResult: null,
          },
        },
        ...(state.activePageId === pageId
          ? { highlightDeviations: false, evaluationResult: null }
          : {}),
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
