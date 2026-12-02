import { create } from 'zustand';
import {
  ANALYSIS_MODE_META,
  AiClientError,
  buildFollowUpContextPayload,
  clearAllStoredCredentials,
  clearStoredApiKey,
  deleteCustomProvider,
  formatCircledStepNumber,
  loadActiveProvider,
  loadProviderConfig,
  resolveProviderDescriptor,
  resolveScanAnchors,
  saveActiveProvider,
  saveProviderFullConfig,
  saveRememberApiKeysPref,
  upsertCustomProvider,
  type AiProtocol,
  type AiProviderDescriptor,
  type AiProviderId,
  type AiScanResult,
  type AnalysisMode,
  type GuidanceMode,
  type ProviderConfigSnapshot,
} from '../core/ai/index.ts';
import type { Stroke } from '../core/canvas/index.ts';
import { buildLegacyDemoScanResult } from '../core/demo/index.ts';
import {
  createInitialAdaptiveState,
  selectTraceForTier,
  setAdaptiveGuidanceMode,
  type AdaptiveControllerState,
  type TraceScoreResult,
} from '../core/evaluation/index.ts';
import type { PersistedTraceSessionRecord } from '../core/storage/index.ts';
import { createAiTraceAdaptiveAndPlaybackActions } from './traceStoreAdaptiveActions.ts';
import { computeCanvasAnchorContext } from '../core/vision/index.ts';
import {
  DEFAULT_PAGE_PRACTICE_STATE,
  buildFollowUpCommitState,
  buildHydratedSessionState,
  buildPageSyncSlice,
  buildPersistedTraceRecord,
  buildSessionCommitState,
  computeScanContentBounds,
  deleteTraceSessionImmediately,
  executeProviderScan,
  loadTraceUiPrefs,
  patchActivePagePractice,
  persistTraceSessionImmediately,
  readProviderSummary,
  saveTraceUiPrefs,
  schedulePersistTraceSession,
  type FollowUpTargetAnchor,
  type PagePracticeState,
  type RunScanParams,
  type SaveProviderSettingsParams,
  type ScanErrorState,
  type ScanIntentMode,
  type ScanStatus,
  type SettingsModalTab,
  type TracePlaybackSpeed,
  type TraceSession,
} from './traceStoreHelpers.ts';

export type {
  FollowUpTargetAnchor,
  PagePracticeState,
  RunScanParams,
  SaveProviderSettingsParams,
  ScanErrorState,
  ScanIntent,
  ScanIntentMode,
  ScanStatus,
  SettingsModalTab,
  TracePlaybackSpeed,
  TraceSession,
} from './traceStoreHelpers.ts';

export interface AiTraceStoreState {
  readonly providersList: readonly AiProviderDescriptor[];
  readonly providerConfigs: Readonly<Record<string, ProviderConfigSnapshot>>;
  readonly activeProvider: AiProviderId;
  readonly activeProviderLabel: string;
  readonly protocol: AiProtocol;
  readonly analysisMode: AnalysisMode;
  readonly guidanceMode: GuidanceMode;
  readonly hasApiKey: boolean;
  readonly isConfigured: boolean;
  readonly maskedApiKey: string;
  readonly model: string;
  readonly endpoint: string;
  readonly supportsVision: boolean;
  readonly rememberApiKeys: boolean;
  readonly userPrompt: string;

  readonly isSettingsOpen: boolean;
  readonly settingsTab: SettingsModalTab;
  readonly settingsTargetProvider: AiProviderId | null;
  readonly scanStatus: ScanStatus;
  readonly scanError: ScanErrorState | null;

  readonly activePageId: string;
  readonly sessionsByPage: Readonly<Record<string, TraceSession>>;
  readonly practiceByPage: Readonly<Record<string, PagePracticeState>>;
  readonly adaptiveByPage: Readonly<Record<string, AdaptiveControllerState>>;
  readonly adaptiveState: AdaptiveControllerState;
  readonly scanIntentMode: ScanIntentMode;
  readonly followUpTargetAnchor: FollowUpTargetAnchor | null;
  readonly traceVisible: boolean;
  readonly traceOpacity: number;
  readonly tracePlaybackSpeed: TracePlaybackSpeed;
  readonly isPlaying: boolean;
  readonly currentStepIndex: number;
  readonly playbackRevision: number;
  readonly hoveredStepIndex: number | null;
  readonly pinnedStepIndex: number | null;
  readonly vectorOverlayVisible: boolean;
  readonly magnifierEnabled: boolean;
  readonly isDiagnosisExpanded: boolean;
  readonly practiceModeEnabled: boolean;
  readonly highlightDeviations: boolean;
  readonly deviationThresholdPx: number;
  readonly evaluationResult: TraceScoreResult | null;

  setAnalysisMode: (mode: AnalysisMode) => void;
  setGuidanceMode: (mode: GuidanceMode) => void;
  setActiveProvider: (provider: AiProviderId) => void;
  setUserPrompt: (prompt: string) => void;
  setScanIntentMode: (mode: ScanIntentMode) => void;
  setFollowUpTargetAnchor: (target: FollowUpTargetAnchor | null) => void;
  prefillStepFollowUp: (target: FollowUpTargetAnchor) => void;
  hydratePersistedSessions: (
    records: readonly PersistedTraceSessionRecord[],
    activePageId: string,
  ) => void;
  setRememberApiKeys: (remember: boolean) => void;
  clearAllKeys: () => void;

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
  startInteractiveDemoSession: (params: {
    pageId: string;
    width: number;
    height: number;
    result: AiScanResult;
    baselineStrokeIds: readonly string[];
    userPrompt: string;
    anchorHintSummary: string;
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

  escalateTierManual: () => void;
  evaluateAdaptivePracticeStroke: (
    latestStroke: Stroke,
    pageWidth: number,
    pageHeight: number,
  ) => void;
  toggleMicroDrill: (segmentId?: string) => void;
  dismissAdaptiveFeedback: () => void;

  setHoveredStepIndex: (stepIndex: number | null) => void;
  setPinnedStepIndex: (stepIndex: number | null) => void;
  setVectorOverlayVisible: (visible: boolean) => void;
  toggleVectorOverlay: () => void;
  setMagnifierEnabled: (enabled: boolean) => void;
  toggleMagnifierEnabled: () => void;
  setAnchorOffset: (anchorId: string, dx: number, dy: number) => void;
  setVectorLayerOffset: (dx: number, dy: number) => void;
  resetSessionOffsets: () => void;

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
const initialSummary = readProviderSummary(loadActiveProvider());
const initialTracePrefs = loadTraceUiPrefs();

export const useAiTraceStore = create<AiTraceStoreState>((set, get) => ({
  providersList: initialSummary.providersList,
  providerConfigs: initialSummary.providerConfigs,
  activeProvider: initialSummary.activeProvider,
  activeProviderLabel: initialSummary.activeProviderLabel,
  protocol: initialSummary.protocol,
  analysisMode: 'qa-annotate',
  guidanceMode: initialTracePrefs.guidanceMode,
  hasApiKey: initialSummary.hasApiKey,
  isConfigured: initialSummary.isConfigured,
  maskedApiKey: initialSummary.maskedApiKey,
  model: initialSummary.model,
  endpoint: initialSummary.endpoint,
  supportsVision: initialSummary.supportsVision,
  rememberApiKeys: initialSummary.rememberApiKeys,
  userPrompt: '',

  isSettingsOpen: false,
  settingsTab: 'ai',
  settingsTargetProvider: null,
  scanStatus: 'idle',
  scanError: null,

  activePageId: '',
  sessionsByPage: {},
  practiceByPage: {},
  adaptiveByPage: {},
  adaptiveState: createInitialAdaptiveState(initialTracePrefs.guidanceMode),
  scanIntentMode: 'follow-up',
  followUpTargetAnchor: null,
  traceVisible: true,
  traceOpacity: initialTracePrefs.traceOpacity,
  tracePlaybackSpeed: initialTracePrefs.tracePlaybackSpeed,
  isPlaying: false,
  currentStepIndex: 0,
  playbackRevision: 0,
  hoveredStepIndex: null,
  pinnedStepIndex: null,
  vectorOverlayVisible: true,
  magnifierEnabled: true,
  isDiagnosisExpanded: true,
  practiceModeEnabled: false,
  highlightDeviations: false,
  deviationThresholdPx: initialTracePrefs.deviationThresholdPx,
  evaluationResult: null,

  setAnalysisMode: (analysisMode) => set({ analysisMode }),

  setGuidanceMode: (guidanceMode) => {
    const state = get();
    saveTraceUiPrefs({
      traceOpacity: state.traceOpacity,
      tracePlaybackSpeed: state.tracePlaybackSpeed,
      deviationThresholdPx: state.deviationThresholdPx,
      guidanceMode,
    });
    const nextAdaptive = setAdaptiveGuidanceMode(state.adaptiveState, guidanceMode);
    const activePageId = state.activePageId;
    const session = activePageId ? state.sessionsByPage[activePageId] : undefined;
    const nextAdaptiveByPage = activePageId
      ? { ...state.adaptiveByPage, [activePageId]: nextAdaptive }
      : state.adaptiveByPage;

    if (!session) {
      set({ guidanceMode, adaptiveState: nextAdaptive, adaptiveByPage: nextAdaptiveByPage });
      return;
    }

    const displaySlice = selectTraceForTier(
      session.result.tracePaths,
      session.result.traceLabels,
      nextAdaptive.unlockedTier,
      nextAdaptive.guidanceMode,
      session.result.traceAnchors ?? [],
    );
    set({
      guidanceMode,
      adaptiveState: nextAdaptive,
      adaptiveByPage: nextAdaptiveByPage,
      traceVisible: true,
      isPlaying: false,
      currentStepIndex: displaySlice.visibleStepCount,
      playbackRevision: state.playbackRevision + 1,
    });
    if (activePageId) {
      schedulePersistTraceSession(activePageId, () =>
        buildPersistedTraceRecord(get(), activePageId),
      );
    }
  },

  setActiveProvider: (provider) => {
    saveActiveProvider(provider);
    set({ ...readProviderSummary(provider), scanError: null });
  },

  setUserPrompt: (userPrompt) =>
    set((state) => ({
      userPrompt,
      followUpTargetAnchor: userPrompt.trim() ? state.followUpTargetAnchor : null,
    })),

  setScanIntentMode: (scanIntentMode) => set({ scanIntentMode }),

  setFollowUpTargetAnchor: (followUpTargetAnchor) => set({ followUpTargetAnchor }),

  prefillStepFollowUp: (target) =>
    set((state) => {
      const badge = formatCircledStepNumber(target.number);
      const prefix = `关于第 ${badge} 步（${target.title}）：`;
      const existingTrimmed = state.userPrompt.trim();
      const withoutPrevPrefix = existingTrimmed.replace(/^关于第\s*\S+\s*步(?:（[^）]*）)?[:：]\s*/, '');
      return {
        scanIntentMode: 'follow-up',
        followUpTargetAnchor: target,
        pinnedStepIndex: target.stepIndex,
        userPrompt: withoutPrevPrefix ? `${prefix}${withoutPrevPrefix}` : prefix,
      };
    }),

  hydratePersistedSessions: (records, activePageId) =>
    set((state) => ({
      activePageId,
      scanIntentMode: 'follow-up',
      followUpTargetAnchor: null,
      playbackRevision: state.playbackRevision + 1,
      ...buildHydratedSessionState(records, activePageId, state.guidanceMode),
    })),

  setRememberApiKeys: (remember) => {
    saveRememberApiKeysPref(remember);
    set(readProviderSummary(get().activeProvider));
  },

  clearAllKeys: () => {
    clearAllStoredCredentials();
    set({ ...readProviderSummary(get().activeProvider), scanError: null });
  },

  openSettings: (targetProvider, tab = 'ai') =>
    set({
      isSettingsOpen: true,
      settingsTab: tab,
      settingsTargetProvider: targetProvider ?? null,
    }),

  setSettingsTab: (settingsTab) => set({ settingsTab }),

  closeSettings: () =>
    set({ isSettingsOpen: false, settingsTargetProvider: null }),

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
        name: customName?.trim() || existing?.name || '自定义模型接口',
        protocol: customProtocol ?? existing?.protocol ?? 'openai-compatible',
        endpoint: rawEndpoint?.trim() || existing?.defaultEndpoint || '',
        model: rawModel?.trim() || existing?.defaultModel || 'gpt-4o',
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
    clearStoredApiKey(provider ?? get().activeProvider);
    set(readProviderSummary(get().activeProvider));
  },

  removeCustomProvider: (providerId) => {
    deleteCustomProvider(providerId);
    set(readProviderSummary(loadActiveProvider()));
  },

  refreshKeyState: () => set(readProviderSummary(get().activeProvider)),

  runScan: async ({
    pageId,
    strokes,
    referenceImages = [],
    width,
    height,
    theme,
    userPromptOverride,
    guidanceModeOverride,
    intent = 'auto',
    followUpTarget,
    focusHighlight,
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

    const hasRefImages = referenceImages.length > 0;
    if (strokes.length === 0 && !hasRefImages) {
      set({
        scanStatus: 'error',
        scanError: {
          code: 'EMPTY_CANVAS',
          message: '当前画布为空，请先导入截图/图片或绘制内容后再点击“AI 扫描”。',
          needsKeySetup: false,
        },
      });
      return;
    }

    // Block text-only providers whenever referenceImages exist on the page, even if strokes also exist
    if (cfg.descriptor.protocol === 'openai-compatible' && !cfg.supportsVision && hasRefImages) {
      set({
        scanStatus: 'error',
        scanError: {
          code: 'VISION_REQUIRED',
          message: `当前模型（${cfg.descriptor.shortName} · ${cfg.model}）为纯文本模式，无法直接识别画布中的截图/图片。请在 API 设置中切换支持视觉的多模态模型（如 Gemini / Qwen-VL / GPT-4o / GLM-4V）。`,
          needsKeySetup: true,
        },
      });
      return;
    }

    if (activeScanController) {
      activeScanController.abort();
    }
    const controller = new AbortController();
    activeScanController = controller;

    const prevSession = get().sessionsByPage[pageId];
    const mode = get().analysisMode;
    const guidanceMode = guidanceModeOverride ?? get().guidanceMode;
    const userPrompt =
      userPromptOverride !== undefined ? userPromptOverride : get().userPrompt;
    const trimmedQuestion = userPrompt.trim();
    const resolvedFollowUp =
      intent === 'new-scan' || Boolean(focusHighlight) || !prevSession || !trimmedQuestion
        ? false
        : intent === 'follow-up' || get().scanIntentMode === 'follow-up';

    const followUpContext =
      resolvedFollowUp && prevSession
        ? buildFollowUpContextPayload({
            previousDiagnosis: prevSession.result.diagnosis,
            anchors: resolveScanAnchors(
              prevSession.result,
              ANALYSIS_MODE_META[prevSession.result.mode].defaultStrokeColor,
            ),
            history: prevSession.followUpHistory,
            question: trimmedQuestion,
          })
        : undefined;

    const strokeAnchorContext = computeCanvasAnchorContext(
      strokes,
      width,
      height,
      referenceImages,
    );
    const contentBounds = computeScanContentBounds(strokes, referenceImages, focusHighlight?.bounds);

    set((state) => {
      if (guidanceModeOverride) {
        saveTraceUiPrefs({
          traceOpacity: state.traceOpacity,
          tracePlaybackSpeed: state.tracePlaybackSpeed,
          deviationThresholdPx: state.deviationThresholdPx,
          guidanceMode: guidanceModeOverride,
        });
      }
      return {
        scanStatus: 'scanning',
        scanError: null,
        ...(guidanceModeOverride ? { guidanceMode: guidanceModeOverride } : {}),
      };
    });

    try {
      const result = await executeProviderScan({
        cfg,
        width,
        height,
        strokes,
        referenceImages,
        theme,
        mode,
        guidanceMode,
        userPrompt,
        hasReferenceImages: hasRefImages,
        contentBounds,
        strokeAnchorContext,
        focusHighlight,
        followUpContext,
        signal: controller.signal,
      });

      if (activeScanController !== controller) {
        return;
      }

      if (resolvedFollowUp && prevSession) {
        const activeTarget = followUpTarget ?? get().followUpTargetAnchor;
        set((state) => {
          const latestPrev = state.sessionsByPage[pageId] ?? prevSession;
          return {
            ...buildFollowUpCommitState(state, latestPrev, result, trimmedQuestion, activeTarget),
            ...(userPromptOverride === undefined ? { userPrompt: '' } : {}),
            followUpTargetAnchor: null,
          };
        });
      } else {
        const session: TraceSession = {
          pageId,
          snapshotWidth: Math.max(1, Math.round(width)),
          snapshotHeight: Math.max(1, Math.round(height)),
          result,
          baselineStrokeIds: strokes.map((s) => s.id),
          createdAt: Date.now(),
          followUpHistory: [],
        };

        set((state) => ({
          ...buildSessionCommitState(state, session, false, {
            ...(guidanceModeOverride ? { guidanceModeOverride } : {}),
          }),
          scanIntentMode: 'follow-up',
          followUpTargetAnchor: null,
        }));
      }

      persistTraceSessionImmediately(buildPersistedTraceRecord(get(), pageId));
    } catch (error: unknown) {
      if (activeScanController !== controller) return;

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
          scanError: { code: error.code, message: error.message, needsKeySetup },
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
    const result = buildLegacyDemoScanResult({
      mode: get().analysisMode,
      width: w,
      height: h,
      provider: get().activeProvider,
      providerLabel: get().activeProviderLabel,
      model: get().model,
    });

    const session: TraceSession = {
      pageId,
      snapshotWidth: w,
      snapshotHeight: h,
      result,
      baselineStrokeIds: [...baselineStrokeIds],
      createdAt: Date.now(),
      followUpHistory: [],
    };
    set((state) => buildSessionCommitState(state, session, true));
    persistTraceSessionImmediately(buildPersistedTraceRecord(get(), pageId));
  },

  startInteractiveDemoSession: ({
    pageId,
    width,
    height,
    result,
    baselineStrokeIds,
    userPrompt,
    anchorHintSummary,
  }) => {
    const now = Date.now();
    const session: TraceSession = {
      pageId,
      snapshotWidth: Math.max(320, Math.round(width)),
      snapshotHeight: Math.max(320, Math.round(height)),
      result,
      baselineStrokeIds: [...baselineStrokeIds],
      createdAt: now,
      followUpHistory: [],
    };

    const initialAdaptive: AdaptiveControllerState = {
      ...createInitialAdaptiveState('socratic'),
      activeFeedback: {
        id: `demo-welcome-${now}`,
        tone: 'info',
        title: '交互演示已就绪（免 API Key）',
        message: anchorHintSummary,
        triggerReason: 'manual-step-change',
        timestamp: now,
      },
    };

    set((state) => {
      saveTraceUiPrefs({
        traceOpacity: state.traceOpacity,
        tracePlaybackSpeed: state.tracePlaybackSpeed,
        deviationThresholdPx: state.deviationThresholdPx,
        guidanceMode: 'socratic',
      });
      return buildSessionCommitState(state, session, true, {
        guidanceModeOverride: 'socratic',
        practiceEnabledOverride: true,
        highlightDeviationsOverride: true,
        adaptiveStateOverride: initialAdaptive,
        userPromptOverride: userPrompt,
        analysisModeOverride: 'stem-solver',
      });
    });
    persistTraceSessionImmediately(buildPersistedTraceRecord(get(), pageId));
  },

  dismissError: () => set({ scanError: null, scanStatus: 'idle' }),

  clearPageTrace: (pageId) => {
    deleteTraceSessionImmediately(pageId);
    set((state) => {
      const nextSessions = { ...state.sessionsByPage };
      delete nextSessions[pageId];
      const nextPractice = { ...state.practiceByPage };
      delete nextPractice[pageId];
      const nextAdaptiveByPage = { ...state.adaptiveByPage };
      delete nextAdaptiveByPage[pageId];
      return {
        sessionsByPage: nextSessions,
        practiceByPage: nextPractice,
        adaptiveByPage: nextAdaptiveByPage,
        ...(state.activePageId === pageId || !state.activePageId
          ? {
              isPlaying: false,
              currentStepIndex: 0,
              hoveredStepIndex: null,
              pinnedStepIndex: null,
              scanStatus: 'idle' as const,
              followUpTargetAnchor: null,
              practiceModeEnabled: false,
              highlightDeviations: false,
              evaluationResult: null,
              adaptiveState: createInitialAdaptiveState(state.guidanceMode),
            }
          : {}),
      };
    });
  },

  removePageData: (pageId, nextActivePageId) => {
    deleteTraceSessionImmediately(pageId);
    set((state) => {
      const nextSessions = { ...state.sessionsByPage };
      delete nextSessions[pageId];
      const nextPractice = { ...state.practiceByPage };
      delete nextPractice[pageId];
      const nextAdaptiveByPage = { ...state.adaptiveByPage };
      delete nextAdaptiveByPage[pageId];
      return {
        sessionsByPage: nextSessions,
        practiceByPage: nextPractice,
        adaptiveByPage: nextAdaptiveByPage,
        ...buildPageSyncSlice(state, nextActivePageId, {
          sessionsByPage: nextSessions,
          practiceByPage: nextPractice,
          adaptiveByPage: nextAdaptiveByPage,
        }),
      };
    });
  },

  syncActivePage: (pageId) =>
    set((state) => {
      if (state.activePageId === pageId) return state;
      return buildPageSyncSlice(state, pageId);
    }),

  setTraceVisible: (traceVisible) => set({ traceVisible }),
  toggleTraceVisible: () => set((state) => ({ traceVisible: !state.traceVisible })),

  setTraceOpacity: (opacity) => {
    const clamped = Math.max(0, Math.min(100, opacity));
    const state = get();
    saveTraceUiPrefs({
      traceOpacity: clamped,
      tracePlaybackSpeed: state.tracePlaybackSpeed,
      deviationThresholdPx: state.deviationThresholdPx,
      guidanceMode: state.guidanceMode,
    });
    set({ traceOpacity: clamped });
  },

  setTracePlaybackSpeed: (speed) => {
    const state = get();
    saveTraceUiPrefs({
      traceOpacity: state.traceOpacity,
      tracePlaybackSpeed: speed,
      deviationThresholdPx: state.deviationThresholdPx,
      guidanceMode: state.guidanceMode,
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
      guidanceMode: state.guidanceMode,
    });
    set({ deviationThresholdPx: clamped });
  },

  setDiagnosisExpanded: (isDiagnosisExpanded) => set({ isDiagnosisExpanded }),

  setPracticeModeEnabled: (practiceModeEnabled) => {
    set((state) =>
      patchActivePagePractice(state, {
        practiceModeEnabled,
        highlightDeviations: practiceModeEnabled ? state.highlightDeviations : false,
      }),
    );
    const pid = get().activePageId;
    if (pid) {
      schedulePersistTraceSession(pid, () => buildPersistedTraceRecord(get(), pid));
    }
  },

  togglePracticeMode: () => get().setPracticeModeEnabled(!get().practiceModeEnabled),

  setHighlightDeviations: (highlightDeviations) =>
    set((state) => patchActivePagePractice(state, { highlightDeviations })),

  toggleHighlightDeviations: () => get().setHighlightDeviations(!get().highlightDeviations),

  setEvaluationResult: (evaluationResult) =>
    set((state) => patchActivePagePractice(state, { evaluationResult })),

  resetPracticeBaseline: (pageId, currentStrokeIds) => {
    set((state) => {
      const session = state.sessionsByPage[pageId];
      if (!session) return state;
      const existing = state.practiceByPage[pageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
      return {
        sessionsByPage: {
          ...state.sessionsByPage,
          [pageId]: { ...session, baselineStrokeIds: [...currentStrokeIds] },
        },
        practiceByPage: {
          ...state.practiceByPage,
          [pageId]: { ...existing, highlightDeviations: false, evaluationResult: null },
        },
        ...(state.activePageId === pageId
          ? { highlightDeviations: false, evaluationResult: null }
          : {}),
      };
    });
    schedulePersistTraceSession(pageId, () => buildPersistedTraceRecord(get(), pageId));
  },

  ...createAiTraceAdaptiveAndPlaybackActions(set, get),
}));
