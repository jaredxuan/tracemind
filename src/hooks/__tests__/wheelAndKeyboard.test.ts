import { afterEach, describe, expect, it } from 'vitest';
import { useAiTraceStore } from '../../store/useAiTraceStore.ts';
import { useCanvasStore } from '../../store/useCanvasStore.ts';
import { isAnyModalDialogOpen } from '../useCanvasKeyboard.ts';
import { classifyWheelGesture } from '../useCanvasWheelZoom.ts';

describe('Canvas Wheel Gesture Classification & Modal Shortcut Interception', () => {
  afterEach(() => {
    useAiTraceStore.getState().closeSettings();
    useCanvasStore.getState().closeWorkspaceManager();
  });

  it('pans on two-finger trackpad scroll and shift+wheel while zooming only on ctrl/meta pinch', () => {
    // Plain two-finger trackpad diagonal scroll -> pan
    const trackpadPan = classifyWheelGesture({
      deltaX: 14,
      deltaY: -28,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    expect(trackpadPan).toEqual({
      kind: 'pan',
      panDeltaX: -14,
      panDeltaY: 28,
    });

    // Shift + vertical wheel -> horizontal pan
    const shiftPan = classifyWheelGesture({
      deltaX: 0,
      deltaY: 45,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: false,
      shiftKey: true,
    });
    expect(shiftPan).toEqual({
      kind: 'pan',
      panDeltaX: -45,
      panDeltaY: 0,
    });

    // Trackpad pinch (ctrlKey: true) -> zoom
    const pinchZoom = classifyWheelGesture({
      deltaX: 0,
      deltaY: -12,
      deltaMode: 0,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
    });
    expect(pinchZoom?.kind).toBe('zoom');
    if (pinchZoom?.kind === 'zoom') {
      expect(pinchZoom.factor).toBeGreaterThan(1);
    }

    // Cmd + wheel zoom
    const metaZoom = classifyWheelGesture({
      deltaX: 0,
      deltaY: 20,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: true,
      shiftKey: false,
    });
    expect(metaZoom?.kind).toBe('zoom');
    if (metaZoom?.kind === 'zoom') {
      expect(metaZoom.factor).toBeLessThan(1);
    }
  });

  it('intercepts canvas keyboard shortcuts whenever Settings or Workspace Manager modal is open', () => {
    expect(isAnyModalDialogOpen()).toBe(false);

    useAiTraceStore.getState().openSettings();
    expect(isAnyModalDialogOpen()).toBe(true);
    useAiTraceStore.getState().closeSettings();
    expect(isAnyModalDialogOpen()).toBe(false);

    useCanvasStore.getState().openWorkspaceManager('files');
    expect(isAnyModalDialogOpen()).toBe(true);
    useCanvasStore.getState().closeWorkspaceManager();
    expect(isAnyModalDialogOpen()).toBe(false);
  });
});
