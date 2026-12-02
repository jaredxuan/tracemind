import { useEffect, useRef, useState } from 'react';
import { pageToScreen, type Point, type ThemeMode, type ViewportState } from '../core/canvas/index.ts';

export interface ActiveTextDraft {
  readonly strokeId: string | null;
  readonly pageX: number;
  readonly pageY: number;
  readonly initialText: string;
  readonly fontSize: number;
  readonly color: string;
  readonly align: 'left' | 'center';
}

export interface CanvasTextEditorProps {
  readonly draft: ActiveTextDraft;
  readonly viewport: ViewportState;
  readonly theme: ThemeMode;
  readonly onCommit: (text: string, anchor: Point) => void;
  readonly onCancel: () => void;
}

/**
 * Zero-chrome inline canvas text editor rendered directly at page coordinates,
 * scaling font size smoothly with the active viewport zoom.
 */
export function CanvasTextEditor({
  draft,
  viewport,
  theme,
  onCommit,
  onCancel,
}: CanvasTextEditorProps) {
  const [text, setText] = useState(draft.initialText);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const committedRef = useRef(false);

  useEffect(() => {
    setText(draft.initialText);
    committedRef.current = false;
  }, [draft]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const raf = window.requestAnimationFrame(() => {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [draft]);

  const screenPos = pageToScreen(draft.pageX, draft.pageY, viewport);
  const scaledFontSize = Math.max(12, Math.round(draft.fontSize * viewport.scale));
  const lines = text.split(/\r?\n/);
  const maxLineChars = Math.max(8, ...lines.map((l) => l.length));
  const minWidthPx = Math.max(120, Math.min(520, Math.round(maxLineChars * scaledFontSize * 0.72 + 28)));
  const rows = Math.max(1, Math.min(12, lines.length));

  const displayColor =
    theme === 'dark' && draft.color.toLowerCase() === '#18181b'
      ? '#f4f4f5'
      : theme === 'light' && draft.color.toLowerCase() === '#f4f4f5'
        ? '#18181b'
        : draft.color;

  const commitOnce = () => {
    if (committedRef.current) return;
    committedRef.current = true;
    onCommit(text, { x: draft.pageX, y: draft.pageY });
  };

  return (
    <div
      data-testid="canvas-text-editor-container"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: draft.align === 'center' ? screenPos.x - minWidthPx / 2 : screenPos.x - 6,
        top: draft.align === 'center' ? screenPos.y - scaledFontSize * 0.7 : screenPos.y - 4,
      }}
      className="absolute z-40"
    >
      <textarea
        ref={textareaRef}
        data-testid="canvas-text-editor"
        aria-label="画布文字输入"
        value={text}
        rows={rows}
        placeholder="输入文字…"
        onChange={(e) => setText(e.target.value)}
        onBlur={commitOnce}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            committedRef.current = true;
            onCancel();
            return;
          }
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            commitOnce();
          }
        }}
        style={{
          fontSize: `${scaledFontSize}px`,
          lineHeight: 1.32,
          color: displayColor,
          minWidth: `${minWidthPx}px`,
          textAlign: draft.align,
        }}
        className="resize-none overflow-hidden rounded-lg border border-zinc-900/35 bg-white/85 px-1.5 py-0.5 font-medium outline-none shadow-sm backdrop-blur-xs placeholder:text-zinc-400 dark:border-white/35 dark:bg-zinc-900/85 dark:placeholder:text-zinc-500"
      />
    </div>
  );
}
