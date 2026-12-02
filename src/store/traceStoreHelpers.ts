import {
  DEFAULT_DEEPSEEK_ENDPOINT,
  DEFAULT_MAX_FOLLOW_UP_ROUNDS,
  analyzeCanvasWithGemini,
  analyzeCanvasWithOpenAiCompatible,
  listAllProviders,
  loadProviderConfig,
  loadRememberApiKeysPref,
  maskApiKey,
  trimFollowUpHistory,
  type AiFollowUpContext,
  type AiProtocol,
  type AiProviderDescriptor,
  type AiProviderId,
  type AiScanResult,
  type AnalysisMode,
  type ContentBounds,
  type GuidanceMode,
  type ProviderConfigSnapshot,
  type TraceFollowUpTurn,
} from '../core/ai/index.ts';
import {
  loadDecodedImagesForPage,
  type BoundingBox,
  type PageReferenceImage,
  type Stroke,
  type ThemeMode,
} from '../core/canvas/index.ts';
import {
  getSharedWorkspaceRepository,
  type PersistedTraceSessionRecord,
} from '../core/storage/index.ts';
import {
  buildStrokeGeometrySummary,
  captureGridSnapshot,
  type GridFocusHighlight,
} from '../core/vision/index.ts';
import {
  createInitialAdaptiveState,
  selectTraceForTier,
  type AdaptiveControllerState,
  type TraceScoreResult,
} from '../core/evaluation/index.ts';

export type ScanStatus = 'idle' | 'scanning' | 'success' | 'error';

export interface ScanErrorState {
  readonly code: string;
  readonly message: string;
  readonly needsKeySetup: boolean;
}

export interface AiSpatialOffset {
  readonly dx: number;
  readonly dy: number;
}

export interface TraceSession {
  readonly pageId: string;
  readonly snapshotWidth: number;
  readonly snapshotHeight: number;
  readonly result: AiScanResult;
  readonly baselineStrokeIds: readonly string[];
  readonly createdAt: number;
  readonly anchorOffsets?: Readonly<Record<string, AiSpatialOffset>>;
  readonly vectorLayerOffset?: AiSpatialOffset;
  readonly followUpHistory?: readonly TraceFollowUpTurn[];
}

export type ScanIntent = 'auto' | 'follow-up' | 'new-scan';
export type ScanIntentMode = 'follow-up' | 'new-scan';

export interface FollowUpTargetAnchor {
  readonly number: number;
  readonly stepIndex: number;
  readonly title: string;
}

export interface RunScanParams {
  readonly pageId: string;
  readonly strokes: readonly Stroke[];
  readonly referenceImages?: readonly PageReferenceImage[];
  readonly width: number;
  readonly height: number;
  readonly theme: ThemeMode;
  readonly userPromptOverride?: string;
  readonly guidanceModeOverride?: GuidanceMode;
  readonly intent?: ScanIntent;
  readonly followUpTarget?: FollowUpTargetAnchor | null;
  readonly focusHighlight?: {
    readonly bounds: BoundingBox;
    readonly gridRangeLabel: string;
  };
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

export const DEFAULT_PAGE_PRACTICE_STATE: PagePracticeState = {
  practiceModeEnabled: false,
  highlightDeviations: false,
  evaluationResult: null,
};

const TRACE_UI_PREFS_STORAGE_KEY = 'tracemind.trace.uiPrefs.v1';

export interface StoredTraceUiPrefs {
  readonly traceOpacity?: number;
  readonly tracePlaybackSpeed?: TracePlaybackSpeed;
  readonly deviationThresholdPx?: number;
  readonly guidanceMode?: GuidanceMode;
}

export function loadTraceUiPrefs(): Required<StoredTraceUiPrefs> {
  const defaults: Required<StoredTraceUiPrefs> = {
    traceOpacity: 88,
    tracePlaybackSpeed: 1,
    deviationThresholdPx: 18,
    guidanceMode: 'standard',
  };
  try {
    const raw = globalThis.localStorage?.getItem(TRACE_UI_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as StoredTraceUiPrefs;
    const speed = parsed.tracePlaybackSpeed;
    return {
      traceOpacity:
        typeof parsed.traceOpacity === 'number' && Number.isFinite(parsed.traceOpacity)
          ? Math.max(
              0,
              Math.min(
                100,
                parsed.traceOpacity > 0 && parsed.traceOpacity <= 1
                  ? Math.round(parsed.traceOpacity * 100)
                  : Math.round(parsed.traceOpacity),
              ),
            )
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
      guidanceMode:
        parsed.guidanceMode === 'socratic' ? 'socratic' : 'standard',
    };
  } catch {
    return defaults;
  }
}

export function saveTraceUiPrefs(prefs: StoredTraceUiPrefs): void {
  try {
    globalThis.localStorage?.setItem(TRACE_UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or restricted context
  }
}

export interface ProviderSummarySnapshot {
  readonly providersList: readonly AiProviderDescriptor[];
  readonly providerConfigs: Readonly<Record<string, ProviderConfigSnapshot>>;
  readonly activeProvider: AiProviderId;
  readonly activeProviderLabel: string;
  readonly protocol: AiProtocol;
  readonly hasApiKey: boolean;
  readonly isConfigured: boolean;
  readonly maskedApiKey: string;
  readonly model: string;
  readonly endpoint: string;
  readonly supportsVision: boolean;
  readonly rememberApiKeys: boolean;
}

export function readProviderSummary(provider: AiProviderId): ProviderSummarySnapshot {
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
    rememberApiKeys: loadRememberApiKeysPref(),
  };
}

export async function executeProviderScan(params: {
  readonly cfg: ProviderConfigSnapshot;
  readonly width: number;
  readonly height: number;
  readonly strokes: readonly Stroke[];
  readonly referenceImages: readonly PageReferenceImage[];
  readonly theme: ThemeMode;
  readonly mode: AnalysisMode;
  readonly guidanceMode: GuidanceMode;
  readonly userPrompt: string;
  readonly hasReferenceImages: boolean;
  readonly contentBounds: ContentBounds | undefined;
  readonly strokeAnchorContext: string;
  readonly focusHighlight: GridFocusHighlight | undefined;
  readonly followUpContext?: AiFollowUpContext | undefined;
  readonly signal: AbortSignal;
}): Promise<AiScanResult> {
  const {
    cfg,
    width,
    height,
    strokes,
    referenceImages,
    theme,
    mode,
    guidanceMode,
    userPrompt,
    hasReferenceImages,
    contentBounds,
    strokeAnchorContext,
    focusHighlight,
    followUpContext,
    signal,
  } = params;

  const shouldCaptureVision =
    cfg.descriptor.protocol === 'gemini-native' || cfg.supportsVision;
  const decodedImages =
    shouldCaptureVision && hasReferenceImages
      ? await loadDecodedImagesForPage(referenceImages)
      : [];

  if (cfg.descriptor.protocol === 'gemini-native') {
    const snapshot = captureGridSnapshot({
      width,
      height,
      strokes,
      ...(decodedImages.length > 0 ? { referenceImages: decodedImages } : {}),
      theme,
      ...(focusHighlight ? { focusHighlight } : {}),
    });
    return analyzeCanvasWithGemini({
      providerId: cfg.provider,
      providerLabel: cfg.descriptor.shortName,
      endpointBase: cfg.endpoint,
      snapshot,
      mode,
      guidanceMode,
      userPrompt,
      hasReferenceImages,
      contentBounds,
      ...(strokeAnchorContext ? { strokeAnchorContext } : {}),
      ...(followUpContext ? { followUpContext } : {}),
      apiKey: cfg.apiKey,
      model: cfg.model,
      signal,
    });
  }

  if (cfg.supportsVision) {
    const snapshot = captureGridSnapshot({
      width,
      height,
      strokes,
      ...(decodedImages.length > 0 ? { referenceImages: decodedImages } : {}),
      theme,
      ...(focusHighlight ? { focusHighlight } : {}),
    });
    return analyzeCanvasWithOpenAiCompatible({
      providerId: cfg.provider,
      providerLabel: cfg.descriptor.shortName,
      snapshot,
      supportsVision: true,
      hasReferenceImages,
      contentBounds,
      userPrompt,
      ...(strokeAnchorContext ? { strokeAnchorContext } : {}),
      ...(followUpContext ? { followUpContext } : {}),
      guidanceMode,
      mode,
      apiKey: cfg.apiKey,
      endpoint: cfg.endpoint,
      model: cfg.model,
      signal,
    });
  }

  const summary = buildStrokeGeometrySummary({
    strokes,
    width,
    height,
    userPrompt,
  });
  return analyzeCanvasWithOpenAiCompatible({
    providerId: cfg.provider,
    providerLabel: cfg.descriptor.shortName,
    summary,
    supportsVision: false,
    contentBounds,
    userPrompt,
    ...(strokeAnchorContext ? { strokeAnchorContext } : {}),
    ...(followUpContext ? { followUpContext } : {}),
    guidanceMode,
    mode,
    apiKey: cfg.apiKey,
    endpoint: cfg.endpoint,
    model: cfg.model,
    signal,
  });
}

export function computeScanContentBounds(
  strokes: readonly Stroke[],
  referenceImages: readonly PageReferenceImage[],
  focusBounds?: BoundingBox,
): ContentBounds | undefined {
  if (focusBounds) {
    return {
      minX: focusBounds.minX,
      minY: focusBounds.minY,
      maxX: focusBounds.maxX,
      maxY: focusBounds.maxY,
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    if (s.bbox.minX < minX) minX = s.bbox.minX;
    if (s.bbox.minY < minY) minY = s.bbox.minY;
    if (s.bbox.maxX > maxX) maxX = s.bbox.maxX;
    if (s.bbox.maxY > maxY) maxY = s.bbox.maxY;
  }
  for (const img of referenceImages) {
    if (img.x < minX) minX = img.x;
    if (img.y < minY) minY = img.y;
    if (img.x + img.width > maxX) maxX = img.x + img.width;
    if (img.y + img.height > maxY) maxY = img.y + img.height;
  }
  return Number.isFinite(minX) && Number.isFinite(minY)
    ? { minX, minY, maxX, maxY }
    : undefined;
}

export interface SessionCommitSliceInput {
  readonly sessionsByPage: Readonly<Record<string, TraceSession>>;
  readonly practiceByPage: Readonly<Record<string, PagePracticeState>>;
  readonly adaptiveByPage: Readonly<Record<string, AdaptiveControllerState>>;
  readonly guidanceMode: GuidanceMode;
  readonly activePageId: string;
  readonly playbackRevision: number;
}

export function buildSessionCommitState(
  state: SessionCommitSliceInput,
  session: TraceSession,
  closeSettings = false,
  options?: {
    guidanceModeOverride?: GuidanceMode;
    practiceEnabledOverride?: boolean;
    highlightDeviationsOverride?: boolean;
    adaptiveStateOverride?: AdaptiveControllerState;
    userPromptOverride?: string;
    analysisModeOverride?: AnalysisMode;
  },
) {
  const { pageId } = session;
  const resolvedGuidanceMode = options?.guidanceModeOverride ?? state.guidanceMode;
  const nextAdaptiveForPage =
    options?.adaptiveStateOverride ??
    createInitialAdaptiveState(resolvedGuidanceMode);

  const nextSessions = {
    ...state.sessionsByPage,
    [pageId]: session,
  };
  const nextPracticeByPage = {
    ...state.practiceByPage,
    [pageId]: {
      practiceModeEnabled:
        options?.practiceEnabledOverride ??
        state.practiceByPage[pageId]?.practiceModeEnabled ??
        false,
      highlightDeviations: options?.highlightDeviationsOverride ?? false,
      evaluationResult: null,
    },
  };
  const nextAdaptiveByPage = {
    ...state.adaptiveByPage,
    [pageId]: nextAdaptiveForPage,
  };
  const settingsReset = closeSettings
    ? { isSettingsOpen: false, settingsTargetProvider: null }
    : {};

  const isTargetPageActive = !state.activePageId || state.activePageId === pageId;
  if (!isTargetPageActive) {
    return {
      ...settingsReset,
      scanStatus: 'success' as const,
      scanError: null,
      sessionsByPage: nextSessions,
      practiceByPage: nextPracticeByPage,
      adaptiveByPage: nextAdaptiveByPage,
    };
  }

  const initialSlice = selectTraceForTier(
    session.result.tracePaths,
    session.result.traceLabels,
    nextAdaptiveForPage.unlockedTier,
    nextAdaptiveForPage.guidanceMode,
    session.result.traceAnchors ?? [],
  );

  return {
    ...settingsReset,
    ...(options?.guidanceModeOverride ? { guidanceMode: options.guidanceModeOverride } : {}),
    ...(options?.analysisModeOverride ? { analysisMode: options.analysisModeOverride } : {}),
    ...(options?.userPromptOverride !== undefined
      ? { userPrompt: options.userPromptOverride }
      : {}),
    scanStatus: 'success' as const,
    scanError: null,
    activePageId: pageId,
    sessionsByPage: nextSessions,
    practiceByPage: nextPracticeByPage,
    adaptiveByPage: nextAdaptiveByPage,
    adaptiveState: nextAdaptiveForPage,
    traceVisible: true,
    isPlaying: false,
    currentStepIndex: initialSlice.visibleStepCount,
    hoveredStepIndex: null,
    pinnedStepIndex: null,
    playbackRevision: state.playbackRevision + 1,
    isDiagnosisExpanded: true,
    practiceModeEnabled: nextPracticeByPage[pageId]!.practiceModeEnabled,
    highlightDeviations: nextPracticeByPage[pageId]!.highlightDeviations,
    evaluationResult: null,
  };
}

/**
 * Merges a multi-turn follow-up response into an existing `TraceSession`, preserving existing
 * canvas anchors/paths when the model returns a purely conversational answer (`[]` overlays),
 * and capping stored conversation turns cleanly to the recent `DEFAULT_MAX_FOLLOW_UP_ROUNDS`.
 */
export function buildFollowUpCommitState(
  state: SessionCommitSliceInput,
  prevSession: TraceSession,
  followUpResult: AiScanResult,
  question: string,
  followUpTarget?: FollowUpTargetAnchor | null,
  now = Date.now(),
) {
  const { pageId } = prevSession;
  const hasUpdatedAnchors = (followUpResult.traceAnchors?.length ?? 0) > 0;
  const hasUpdatedVectors =
    followUpResult.tracePaths.length > 0 || followUpResult.traceLabels.length > 0;
  const hasUpdatedOverlays = hasUpdatedAnchors || hasUpdatedVectors;

  const fallbackAnchors = hasUpdatedAnchors
    ? followUpResult.traceAnchors
    : prevSession.result.traceAnchors;
  const mergedResult: AiScanResult = hasUpdatedOverlays
    ? {
        ...followUpResult,
        ...(fallbackAnchors ? { traceAnchors: fallbackAnchors } : {}),
      }
    : {
        ...prevSession.result,
        provider: followUpResult.provider,
        ...(followUpResult.providerLabel
          ? { providerLabel: followUpResult.providerLabel }
          : {}),
        model: followUpResult.model,
        diagnosis: followUpResult.diagnosis,
      };

  const userTurn: TraceFollowUpTurn = {
    id: `fu-u-${now}-${Math.random().toString(36).slice(2, 6)}`,
    role: 'user',
    text: question.trim(),
    ...(followUpTarget ? { anchorNumber: followUpTarget.number, stepTitle: followUpTarget.title } : {}),
    createdAt: now,
  };
  const assistantTurn: TraceFollowUpTurn = {
    id: `fu-a-${now + 1}-${Math.random().toString(36).slice(2, 6)}`,
    role: 'assistant',
    text: followUpResult.diagnosis,
    ...(followUpTarget ? { anchorNumber: followUpTarget.number, stepTitle: followUpTarget.title } : {}),
    createdAt: now + 1,
  };

  const nextHistory = trimFollowUpHistory(
    [...(prevSession.followUpHistory ?? []), userTurn, assistantTurn],
    DEFAULT_MAX_FOLLOW_UP_ROUNDS,
  );

  const nextSession: TraceSession = {
    ...prevSession,
    result: mergedResult,
    followUpHistory: nextHistory,
    ...(hasUpdatedOverlays
      ? { anchorOffsets: {}, vectorLayerOffset: { dx: 0, dy: 0 } }
      : {}),
  };

  const existingAdaptive =
    state.adaptiveByPage[pageId] ?? createInitialAdaptiveState(state.guidanceMode);
  const nextAdaptiveForPage = hasUpdatedOverlays
    ? createInitialAdaptiveState(existingAdaptive.guidanceMode)
    : existingAdaptive;

  const nextSessions = {
    ...state.sessionsByPage,
    [pageId]: nextSession,
  };
  const nextAdaptiveByPage = {
    ...state.adaptiveByPage,
    [pageId]: nextAdaptiveForPage,
  };

  const isTargetPageActive = !state.activePageId || state.activePageId === pageId;
  if (!isTargetPageActive) {
    return {
      scanStatus: 'success' as const,
      scanError: null,
      sessionsByPage: nextSessions,
      adaptiveByPage: nextAdaptiveByPage,
    };
  }

  const nextSlice = selectTraceForTier(
    mergedResult.tracePaths,
    mergedResult.traceLabels,
    nextAdaptiveForPage.unlockedTier,
    nextAdaptiveForPage.guidanceMode,
    mergedResult.traceAnchors ?? [],
  );

  return {
    scanStatus: 'success' as const,
    scanError: null,
    sessionsByPage: nextSessions,
    adaptiveByPage: nextAdaptiveByPage,
    adaptiveState: nextAdaptiveForPage,
    traceVisible: true,
    isPlaying: false,
    currentStepIndex: nextSlice.visibleStepCount,
    hoveredStepIndex: null,
    ...(hasUpdatedOverlays ? { pinnedStepIndex: null } : {}),
    playbackRevision: state.playbackRevision + 1,
    isDiagnosisExpanded: true,
  };
}

export function buildPersistedTraceRecord(
  state: {
    readonly sessionsByPage: Readonly<Record<string, TraceSession>>;
    readonly adaptiveByPage: Readonly<Record<string, AdaptiveControllerState>>;
    readonly practiceByPage: Readonly<Record<string, PagePracticeState>>;
  },
  pageId: string,
): PersistedTraceSessionRecord | null {
  const session = state.sessionsByPage[pageId];
  if (!session) return null;
  const adaptive = state.adaptiveByPage[pageId];
  const practice = state.practiceByPage[pageId];
  return {
    pageId: session.pageId,
    snapshotWidth: session.snapshotWidth,
    snapshotHeight: session.snapshotHeight,
    result: session.result,
    baselineStrokeIds: [...session.baselineStrokeIds],
    createdAt: session.createdAt,
    ...(session.anchorOffsets ? { anchorOffsets: session.anchorOffsets } : {}),
    ...(session.vectorLayerOffset ? { vectorLayerOffset: session.vectorLayerOffset } : {}),
    ...(session.followUpHistory ? { followUpHistory: session.followUpHistory } : {}),
    ...(adaptive ? { adaptiveState: adaptive } : {}),
    ...(practice
      ? {
          practiceModeEnabled: practice.practiceModeEnabled,
          highlightDeviations: practice.highlightDeviations,
        }
      : {}),
    updatedAt: Date.now(),
  };
}

const sessionPersistTimers = new Map<string, ReturnType<typeof globalThis.setTimeout>>();

export function cancelScheduledSessionPersist(pageId: string): void {
  const timer = sessionPersistTimers.get(pageId);
  if (timer !== undefined) {
    globalThis.clearTimeout(timer);
    sessionPersistTimers.delete(pageId);
  }
}

export function persistTraceSessionImmediately(record: PersistedTraceSessionRecord | null): void {
  if (!record || typeof globalThis.indexedDB === 'undefined') {
    return;
  }
  cancelScheduledSessionPersist(record.pageId);
  void getSharedWorkspaceRepository()
    .saveTraceSession(record)
    .catch(() => {
      // Ignore storage errors in restricted or synthetic contexts
    });
}

export function schedulePersistTraceSession(
  pageId: string,
  readRecord: () => PersistedTraceSessionRecord | null,
  delayMs = 180,
): void {
  if (!pageId || typeof globalThis.indexedDB === 'undefined') {
    return;
  }
  cancelScheduledSessionPersist(pageId);
  const timer = globalThis.setTimeout(() => {
    sessionPersistTimers.delete(pageId);
    const record = readRecord();
    if (record) {
      void getSharedWorkspaceRepository()
        .saveTraceSession(record)
        .catch(() => {
          // Ignore storage errors
        });
    }
  }, delayMs);
  sessionPersistTimers.set(pageId, timer);
}

export function deleteTraceSessionImmediately(pageId: string): void {
  if (!pageId) return;
  cancelScheduledSessionPersist(pageId);
  if (typeof globalThis.indexedDB === 'undefined') {
    return;
  }
  void getSharedWorkspaceRepository()
    .deleteTraceSession(pageId)
    .catch(() => {
      // Ignore storage errors
    });
}

export function buildHydratedSessionState(
  records: readonly PersistedTraceSessionRecord[],
  activePageId: string,
  defaultGuidanceMode: GuidanceMode,
) {
  const sessionsByPage: Record<string, TraceSession> = {};
  const adaptiveByPage: Record<string, AdaptiveControllerState> = {};
  const practiceByPage: Record<string, PagePracticeState> = {};

  for (const rec of records) {
    sessionsByPage[rec.pageId] = {
      pageId: rec.pageId,
      snapshotWidth: rec.snapshotWidth,
      snapshotHeight: rec.snapshotHeight,
      result: rec.result,
      baselineStrokeIds: [...rec.baselineStrokeIds],
      createdAt: rec.createdAt,
      ...(rec.anchorOffsets ? { anchorOffsets: rec.anchorOffsets } : {}),
      ...(rec.vectorLayerOffset ? { vectorLayerOffset: rec.vectorLayerOffset } : {}),
      ...(rec.followUpHistory ? { followUpHistory: rec.followUpHistory } : {}),
    };
    adaptiveByPage[rec.pageId] =
      rec.adaptiveState ?? createInitialAdaptiveState(defaultGuidanceMode);
    practiceByPage[rec.pageId] = {
      practiceModeEnabled: Boolean(rec.practiceModeEnabled),
      highlightDeviations: Boolean(rec.highlightDeviations),
      evaluationResult: null,
    };
  }

  const activeSession = activePageId ? sessionsByPage[activePageId] : undefined;
  const activeAdaptive =
    (activePageId ? adaptiveByPage[activePageId] : undefined) ??
    createInitialAdaptiveState(defaultGuidanceMode);
  const activePractice =
    (activePageId ? practiceByPage[activePageId] : undefined) ??
    DEFAULT_PAGE_PRACTICE_STATE;

  const initialSlice = activeSession
    ? selectTraceForTier(
        activeSession.result.tracePaths,
        activeSession.result.traceLabels,
        activeAdaptive.unlockedTier,
        activeAdaptive.guidanceMode,
        activeSession.result.traceAnchors ?? [],
      )
    : null;

  return {
    sessionsByPage,
    adaptiveByPage,
    practiceByPage,
    adaptiveState: activeAdaptive,
    guidanceMode: activeAdaptive.guidanceMode,
    practiceModeEnabled: activePractice.practiceModeEnabled,
    highlightDeviations: activePractice.highlightDeviations,
    evaluationResult: null,
    currentStepIndex: initialSlice ? initialSlice.visibleStepCount : 0,
    traceVisible: true,
    isPlaying: false,
    hoveredStepIndex: null,
    pinnedStepIndex: null,
  };
}

export function buildPageSyncSlice(
  state: SessionCommitSliceInput,
  pageId: string,
  overrideMaps?: {
    readonly sessionsByPage?: Readonly<Record<string, TraceSession>>;
    readonly practiceByPage?: Readonly<Record<string, PagePracticeState>>;
    readonly adaptiveByPage?: Readonly<Record<string, AdaptiveControllerState>>;
  },
) {
  const sessions = overrideMaps?.sessionsByPage ?? state.sessionsByPage;
  const practiceMap = overrideMaps?.practiceByPage ?? state.practiceByPage;
  const adaptiveMap = overrideMaps?.adaptiveByPage ?? state.adaptiveByPage;

  const nextPractice = practiceMap[pageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
  const nextPageAdaptive =
    adaptiveMap[pageId] ?? createInitialAdaptiveState(state.guidanceMode);
  const nextSession = sessions[pageId];
  const total = nextSession
    ? selectTraceForTier(
        nextSession.result.tracePaths,
        nextSession.result.traceLabels,
        nextPageAdaptive.unlockedTier,
        nextPageAdaptive.guidanceMode,
        nextSession.result.traceAnchors ?? [],
      ).visibleStepCount
    : 0;

  return {
    activePageId: pageId,
    adaptiveState: nextPageAdaptive,
    followUpTargetAnchor: null,
    scanIntentMode: 'follow-up' as const,
    isPlaying: false,
    currentStepIndex: total,
    hoveredStepIndex: null,
    pinnedStepIndex: null,
    playbackRevision: state.playbackRevision + 1,
    practiceModeEnabled: nextPractice.practiceModeEnabled,
    highlightDeviations: nextPractice.highlightDeviations,
    evaluationResult: nextPractice.evaluationResult,
  };
}

export function patchActivePagePractice(
  state: {
    readonly activePageId: string;
    readonly practiceByPage: Readonly<Record<string, PagePracticeState>>;
  },
  patch: Partial<PagePracticeState>,
) {
  const pageId = state.activePageId;
  const existing = state.practiceByPage[pageId] ?? DEFAULT_PAGE_PRACTICE_STATE;
  const merged: PagePracticeState = { ...existing, ...patch };
  return {
    ...patch,
    ...(pageId
      ? { practiceByPage: { ...state.practiceByPage, [pageId]: merged } }
      : {}),
  };
}
