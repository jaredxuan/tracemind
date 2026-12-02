import type { StoreApi } from 'zustand';
import {
  createHeadlessSvgGeometry,
  escalateAdaptiveTier,
  evaluateAdaptiveStrokeStep,
  sampleSvgReferencePaths,
  selectTraceForTier,
  toggleAdaptiveMicroDrill,
  type AdaptiveControllerState,
} from '../core/evaluation/index.ts';
import {
  buildPersistedTraceRecord,
  schedulePersistTraceSession,
} from './traceStoreHelpers.ts';
import type { AiTraceStoreState } from './useAiTraceStore.ts';

type SetAiTraceState = StoreApi<AiTraceStoreState>['setState'];
type GetAiTraceState = StoreApi<AiTraceStoreState>['getState'];

export function createAiTraceAdaptiveAndPlaybackActions(
  set: SetAiTraceState,
  get: GetAiTraceState,
): Pick<
  AiTraceStoreState,
  | 'escalateTierManual'
  | 'evaluateAdaptivePracticeStroke'
  | 'toggleMicroDrill'
  | 'dismissAdaptiveFeedback'
  | 'setHoveredStepIndex'
  | 'setPinnedStepIndex'
  | 'setVectorOverlayVisible'
  | 'toggleVectorOverlay'
  | 'setMagnifierEnabled'
  | 'toggleMagnifierEnabled'
  | 'setAnchorOffset'
  | 'setVectorLayerOffset'
  | 'resetSessionOffsets'
  | 'play'
  | 'pause'
  | 'togglePlay'
  | 'replay'
  | 'jumpToStep'
  | 'advanceStep'
  | 'prevStep'
  | 'nextStep'
  | 'resetPlaybackForPage'
> {
  return {
    escalateTierManual: () => {
      set((state) => {
        const pageId = state.activePageId;
        const session = pageId ? state.sessionsByPage[pageId] : undefined;
        if (!session) return state;

        const prevSlice = selectTraceForTier(
          session.result.tracePaths,
          session.result.traceLabels,
          state.adaptiveState.unlockedTier,
          state.adaptiveState.guidanceMode,
          session.result.traceAnchors ?? [],
        );
        const nextAdaptive = escalateAdaptiveTier(state.adaptiveState);
        const nextSlice = selectTraceForTier(
          session.result.tracePaths,
          session.result.traceLabels,
          nextAdaptive.unlockedTier,
          nextAdaptive.guidanceMode,
          session.result.traceAnchors ?? [],
        );
        const didUnlockMore =
          nextSlice.visibleStepCount > prevSlice.visibleStepCount;

        return {
          adaptiveState: nextAdaptive,
          adaptiveByPage: { ...state.adaptiveByPage, [pageId]: nextAdaptive },
          traceVisible: true,
          ...(didUnlockMore
            ? {
                currentStepIndex: nextSlice.visibleStepCount,
                isPlaying: false,
                playbackRevision: state.playbackRevision + 1,
              }
            : {}),
        };
      });
      const pid = get().activePageId;
      if (pid) {
        schedulePersistTraceSession(pid, () => buildPersistedTraceRecord(get(), pid));
      }
    },

    evaluateAdaptivePracticeStroke: (latestStroke, pageWidth, pageHeight) => {
      set((state) => {
        const pageId = state.activePageId;
        const session = pageId ? state.sessionsByPage[pageId] : undefined;
        if (!session || state.adaptiveState.guidanceMode !== 'socratic') return state;

        const prevSlice = selectTraceForTier(
          session.result.tracePaths,
          session.result.traceLabels,
          state.adaptiveState.unlockedTier,
          state.adaptiveState.guidanceMode,
          session.result.traceAnchors ?? [],
        );
        const scaleX = pageWidth > 0 ? session.snapshotWidth / pageWidth : 1;
        const scaleY = pageHeight > 0 ? session.snapshotHeight / pageHeight : 1;
        const evalOutcome = evaluateAdaptiveStrokeStep(
          state.adaptiveState,
          latestStroke,
          session.result.tracePaths,
          {
            scaleX,
            scaleY,
            deviationThresholdPx: state.deviationThresholdPx,
            coverageRadiusPx: state.deviationThresholdPx,
            canvasWidth: pageWidth,
            canvasHeight: pageHeight,
            ...(session.result.traceAnchors ? { traceAnchors: session.result.traceAnchors } : {}),
          },
        );

        const nextAdaptive = evalOutcome.nextState;
        const nextAdaptiveByPage = { ...state.adaptiveByPage, [pageId]: nextAdaptive };

        if (evalOutcome.didEscalate) {
          const nextSlice = selectTraceForTier(
            session.result.tracePaths,
            session.result.traceLabels,
            nextAdaptive.unlockedTier,
            nextAdaptive.guidanceMode,
            session.result.traceAnchors ?? [],
          );
          const didUnlockMore =
            nextSlice.visibleStepCount > prevSlice.visibleStepCount;
          return {
            adaptiveState: nextAdaptive,
            adaptiveByPage: nextAdaptiveByPage,
            traceVisible: true,
            ...(didUnlockMore
              ? {
                  currentStepIndex: nextSlice.visibleStepCount,
                  isPlaying: false,
                  playbackRevision: state.playbackRevision + 1,
                }
              : {}),
          };
        }
        return { adaptiveState: nextAdaptive, adaptiveByPage: nextAdaptiveByPage };
      });
      const pid = get().activePageId;
      if (pid) {
        schedulePersistTraceSession(pid, () => buildPersistedTraceRecord(get(), pid));
      }
    },

    toggleMicroDrill: (segmentId) =>
      set((state) => {
        const pageId = state.activePageId;
        const session = pageId ? state.sessionsByPage[pageId] : undefined;
        if (!session) return state;

        const displaySlice = selectTraceForTier(
          session.result.tracePaths,
          session.result.traceLabels,
          state.adaptiveState.unlockedTier,
          state.adaptiveState.guidanceMode,
          session.result.traceAnchors ?? [],
        );
        const refPoints = sampleSvgReferencePaths(
          displaySlice.visiblePaths,
          6,
          createHeadlessSvgGeometry,
        );
        const nextAdaptive = toggleAdaptiveMicroDrill(
          state.adaptiveState,
          state.evaluationResult?.deviatedSegments ?? [],
          refPoints,
          segmentId,
        );
        return {
          adaptiveState: nextAdaptive,
          adaptiveByPage: { ...state.adaptiveByPage, [pageId]: nextAdaptive },
          ...(nextAdaptive.microDrillActive ? { traceVisible: true } : {}),
        };
      }),

    dismissAdaptiveFeedback: () =>
      set((state) => {
        if (!state.adaptiveState.activeFeedback) return state;
        const nextAdaptive: AdaptiveControllerState = {
          ...state.adaptiveState,
          activeFeedback: null,
        };
        return {
          adaptiveState: nextAdaptive,
          ...(state.activePageId
            ? { adaptiveByPage: { ...state.adaptiveByPage, [state.activePageId]: nextAdaptive } }
            : {}),
        };
      }),

    setHoveredStepIndex: (hoveredStepIndex) => set({ hoveredStepIndex }),

    setPinnedStepIndex: (pinnedStepIndex) => set({ pinnedStepIndex }),

    setVectorOverlayVisible: (vectorOverlayVisible) => set({ vectorOverlayVisible }),

    toggleVectorOverlay: () =>
      set((state) => ({ vectorOverlayVisible: !state.vectorOverlayVisible })),

    setMagnifierEnabled: (magnifierEnabled) => set({ magnifierEnabled }),

    toggleMagnifierEnabled: () =>
      set((state) => ({ magnifierEnabled: !state.magnifierEnabled })),

    setAnchorOffset: (anchorId, dx, dy) => {
      set((state) => {
        const pageId = state.activePageId;
        const session = pageId ? state.sessionsByPage[pageId] : undefined;
        if (!session) return state;
        return {
          sessionsByPage: {
            ...state.sessionsByPage,
            [pageId]: {
              ...session,
              anchorOffsets: {
                ...(session.anchorOffsets ?? {}),
                [anchorId]: { dx: Math.round(dx), dy: Math.round(dy) },
              },
            },
          },
        };
      });
      const pid = get().activePageId;
      if (pid) {
        schedulePersistTraceSession(pid, () => buildPersistedTraceRecord(get(), pid));
      }
    },

    setVectorLayerOffset: (dx, dy) => {
      set((state) => {
        const pageId = state.activePageId;
        const session = pageId ? state.sessionsByPage[pageId] : undefined;
        if (!session) return state;
        return {
          sessionsByPage: {
            ...state.sessionsByPage,
            [pageId]: {
              ...session,
              vectorLayerOffset: { dx: Math.round(dx), dy: Math.round(dy) },
            },
          },
        };
      });
      const pid = get().activePageId;
      if (pid) {
        schedulePersistTraceSession(pid, () => buildPersistedTraceRecord(get(), pid));
      }
    },

    resetSessionOffsets: () => {
      set((state) => {
        const pageId = state.activePageId;
        const session = pageId ? state.sessionsByPage[pageId] : undefined;
        if (!session) return state;
        return {
          sessionsByPage: {
            ...state.sessionsByPage,
            [pageId]: {
              ...session,
              anchorOffsets: {},
              vectorLayerOffset: { dx: 0, dy: 0 },
            },
          },
        };
      });
      const pid = get().activePageId;
      if (pid) {
        schedulePersistTraceSession(pid, () => buildPersistedTraceRecord(get(), pid));
      }
    },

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
        return next >= totalSteps
          ? { currentStepIndex: totalSteps, isPlaying: false }
          : { currentStepIndex: next };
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
        const adaptive = state.adaptiveByPage[pageId] ?? state.adaptiveState;
        const total = session
          ? selectTraceForTier(
              session.result.tracePaths,
              session.result.traceLabels,
              adaptive.unlockedTier,
              adaptive.guidanceMode,
              session.result.traceAnchors ?? [],
            ).visibleStepCount
          : 0;
        return {
          isPlaying: false,
          currentStepIndex: total,
          playbackRevision: state.playbackRevision + 1,
        };
      }),
  };
}
