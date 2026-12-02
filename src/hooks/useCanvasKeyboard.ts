import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export interface QHotkeySession {
  readonly pressStartedAt: number;
  readonly wasAlreadyStickyFocus: boolean;
  drewDuringHold: boolean;
}

export interface UseCanvasKeyboardOptions {
  readonly isFocusDragRef: MutableRefObject<boolean>;
  readonly onResetViewport?: () => void;
}

export interface UseCanvasKeyboardResult {
  readonly isSpacePressed: boolean;
  readonly isSpacePressedRef: MutableRefObject<boolean>;
  readonly qHotkeyRef: MutableRefObject<QHotkeySession | null>;
  readonly restoreFocusAfterDragRef: MutableRefObject<boolean>;
}

/** Checks whether any blocking modal dialog is currently open on screen or in app state. */
export function isAnyModalDialogOpen(): boolean {
  if (
    useAiTraceStore.getState().isSettingsOpen ||
    useCanvasStore.getState().isWorkspaceManagerOpen
  ) {
    return true;
  }
  if (typeof document !== 'undefined') {
    return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
  }
  return false;
}

/** Checks whether the keyboard event originated from a text-editable control. */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT') {
    const inputType = (target as HTMLInputElement).type.toLowerCase();
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes(
      inputType,
    );
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[contenteditable="true"]'));
}

/**
 * Attaches canvas-wide keyboard shortcuts:
 * - Space hold -> pan mode
 * - Q tap -> toggle focus lasso mode; Q hold -> temporary focus lasso
 * - Escape -> exit focus selection/mode
 * - Ctrl/Cmd+0 -> reset/fit viewport
 * - Ctrl/Cmd+Z / Shift+Z / Y -> undo / redo
 * - P / H / E -> pen / highlighter / eraser
 */
export function useCanvasKeyboard({
  isFocusDragRef,
  onResetViewport,
}: UseCanvasKeyboardOptions): UseCanvasKeyboardResult {
  const resetViewport = useCanvasStore((s) => s.resetViewport);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const setTool = useCanvasStore((s) => s.setTool);
  const setFocusMode = useCanvasStore((s) => s.setFocusMode);
  const clearFocusSelection = useCanvasStore((s) => s.clearFocusSelection);

  const isSpacePressedRef = useRef(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const qHotkeyRef = useRef<QHotkeySession | null>(null);
  const restoreFocusAfterDragRef = useRef(false);

  useEffect(() => {
    const releaseSpaceAndKeys = () => {
      if (isSpacePressedRef.current) {
        isSpacePressedRef.current = false;
        setIsSpacePressed(false);
      }
      qHotkeyRef.current = null;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isAnyModalDialogOpen()) {
        releaseSpaceAndKeys();
        return;
      }
      if (isEditableEventTarget(event.target) || isEditableEventTarget(document.activeElement)) {
        return;
      }

      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (event.key === 'Escape') {
        const store = useCanvasStore.getState();
        if (store.editingTextStrokeId) {
          store.setEditingTextStrokeId(null);
          return;
        }
        if (store.selectedStrokeIds.length > 0) {
          store.clearSelectedStrokes();
          return;
        }
        if (store.isImageEditMode) {
          store.setImageEditMode(false);
          return;
        }
        if (store.focusSelection || store.isFocusMode) {
          clearFocusSelection();
          setFocusMode(false);
        }
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        const store = useCanvasStore.getState();
        if (store.selectedStrokeIds.length > 0) {
          event.preventDefault();
          const toDelete = [...store.selectedStrokeIds];
          store.clearSelectedStrokes();
          store.eraseStrokesByIds(toDelete);
          return;
        }
      }

      if (mod && key === 'd') {
        const store = useCanvasStore.getState();
        if (store.selectedStrokeIds.length > 0) {
          event.preventDefault();
          store.duplicateStrokesByIds(store.selectedStrokeIds);
          return;
        }
      }

      if (mod && key === 'a') {
        const store = useCanvasStore.getState();
        if (store.activeTool === 'select' && store.strokes.length > 0) {
          event.preventDefault();
          store.setSelectedStrokeIds(store.strokes.map((s) => s.id));
          return;
        }
      }

      if ((event.code === 'Space' || event.key === ' ') && !mod && !event.altKey) {
        event.preventDefault();
        if (!isSpacePressedRef.current) {
          isSpacePressedRef.current = true;
          setIsSpacePressed(true);
        }
        return;
      }

      if (mod && (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0')) {
        event.preventDefault();
        if (onResetViewport) {
          onResetViewport();
        } else {
          resetViewport();
        }
        return;
      }

      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if (mod && key === 'y') {
        event.preventDefault();
        redo();
        return;
      }

      if (!mod && !event.altKey) {
        if (key === 'v') {
          setTool('select');
        } else if (key === 'p') {
          setTool('pen');
        } else if (key === 'h') {
          setTool('highlighter');
        } else if (key === 'r') {
          setTool('rect');
        } else if (key === 'o') {
          setTool('ellipse');
        } else if (key === 'l') {
          setTool('line');
        } else if (key === 'a') {
          setTool('arrow');
        } else if (key === 't') {
          setTool('text');
        } else if (key === 'e') {
          setTool('eraser');
        } else if (key === 'q') {
          event.preventDefault();
          if (event.repeat) return;
          const store = useCanvasStore.getState();
          qHotkeyRef.current = {
            pressStartedAt: performance.now(),
            wasAlreadyStickyFocus: store.isFocusMode,
            drewDuringHold: false,
          };
          restoreFocusAfterDragRef.current = false;
          if (!store.isFocusMode) {
            setFocusMode(true);
          }
        }
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (isAnyModalDialogOpen()) {
        releaseSpaceAndKeys();
        return;
      }
      if (event.code === 'Space' || event.key === ' ') {
        if (isSpacePressedRef.current) {
          isSpacePressedRef.current = false;
          setIsSpacePressed(false);
        }
        return;
      }

      if (event.key.toLowerCase() === 'q') {
        const qState = qHotkeyRef.current;
        qHotkeyRef.current = null;
        if (!qState) return;

        const heldDurationMs = performance.now() - qState.pressStartedAt;
        if (isFocusDragRef.current) {
          restoreFocusAfterDragRef.current = true;
          return;
        }
        if (qState.drewDuringHold || heldDurationMs >= 220) {
          setFocusMode(false);
        } else if (qState.wasAlreadyStickyFocus) {
          clearFocusSelection();
          setFocusMode(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', releaseSpaceAndKeys);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', releaseSpaceAndKeys);
    };
  }, [clearFocusSelection, isFocusDragRef, onResetViewport, redo, resetViewport, setFocusMode, setTool, undo]);

  return {
    isSpacePressed,
    isSpacePressedRef,
    qHotkeyRef,
    restoreFocusAfterDragRef,
  };
}
