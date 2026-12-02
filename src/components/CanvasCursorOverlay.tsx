import type { MutableRefObject } from 'react';
import { ImagePlus } from 'lucide-react';
import {
  isShapeTool,
  resolveStrokeDisplayColor,
  type DrawTool,
  type ThemeMode,
  type ToolSizes,
} from '../core/canvas/index.ts';

export interface CanvasCursorOverlayProps {
  readonly isDragOverImage: boolean;
  readonly cursorElRef: MutableRefObject<HTMLDivElement | null>;
  readonly isSpacePressed: boolean;
  readonly isPanning: boolean;
  readonly isFocusMode: boolean;
  readonly activeTool: DrawTool;
  readonly activeColor: string;
  readonly toolSizes: ToolSizes;
  readonly viewportScale: number;
  readonly theme: ThemeMode;
}

export function CanvasCursorOverlay({
  isDragOverImage,
  cursorElRef,
  isSpacePressed,
  isPanning,
  isFocusMode,
  activeTool,
  activeColor,
  toolSizes,
  viewportScale,
  theme,
}: CanvasCursorOverlayProps) {
  const brushSizePx =
    activeTool === 'highlighter'
      ? toolSizes.highlighter
      : activeTool === 'eraser'
        ? toolSizes.eraser
        : isShapeTool(activeTool)
          ? (toolSizes.shape ?? toolSizes.pen)
          : toolSizes.pen;

  const cursorDiameter = isFocusMode
    ? 22
    : activeTool === 'eraser'
      ? toolSizes.eraser
      : Math.max(4, Math.min(brushSizePx * viewportScale, 96));

  const cursorColor = isFocusMode
    ? '#06b6d4'
    : activeTool === 'eraser'
      ? undefined
      : resolveStrokeDisplayColor(activeColor, theme);

  const allowCursorTool =
    !isSpacePressed &&
    !isPanning &&
    (isFocusMode || (activeTool !== 'select' && activeTool !== 'text'));

  return (
    <>
      {isDragOverImage && (
        <div
          data-testid="image-drop-overlay"
          className="pointer-events-none absolute inset-4 z-40 rounded-3xl border-2 border-dashed border-zinc-900/50 bg-zinc-900/5 backdrop-blur-[2px] flex items-center justify-center dark:border-white/50 dark:bg-white/5"
        >
          <div className="flex items-center gap-2.5 px-5 py-3 rounded-2xl bg-white/95 text-zinc-800 text-sm font-semibold shadow-xl dark:bg-zinc-900/95 dark:text-zinc-100">
            <ImagePlus className="w-5 h-5" />
            <span>松手将截图 / 参考图片导入当前画布</span>
          </div>
        </div>
      )}

      <div
        ref={cursorElRef}
        aria-hidden="true"
        data-testid="canvas-brush-cursor"
        className="pointer-events-none absolute top-0 left-0 will-change-transform"
        style={{
          transform: 'translate3d(-9999px, -9999px, 0)',
          opacity: 0,
        }}
      >
        {allowCursorTool && (
          <div
            className="-translate-x-1/2 -translate-y-1/2 rounded-full transition-[width,height] duration-75"
            style={{
              width: cursorDiameter,
              height: cursorDiameter,
              border: isFocusMode
                ? '1.5px dashed #06b6d4'
                : activeTool === 'eraser'
                  ? theme === 'dark'
                    ? '1.5px solid rgba(244, 244, 245, 0.78)'
                    : '1.5px solid rgba(24, 24, 27, 0.72)'
                  : `1.5px solid ${cursorColor ?? '#18181b'}`,
              backgroundColor: isFocusMode
                ? 'rgba(6, 182, 212, 0.10)'
                : activeTool === 'eraser'
                  ? theme === 'dark'
                    ? 'rgba(255, 255, 255, 0.08)'
                    : 'rgba(24, 24, 27, 0.06)'
                  : activeTool === 'highlighter'
                    ? `${cursorColor ?? '#fde047'}44`
                    : 'transparent',
            }}
          />
        )}
      </div>
    </>
  );
}
