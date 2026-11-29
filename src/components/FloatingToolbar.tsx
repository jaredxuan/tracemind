import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eraser,
  File as FileBlankIcon,
  Grid3X3,
  Highlighter,
  LayoutGrid,
  Moon,
  PenTool,
  Redo2,
  Rows3,
  ScanSearch,
  Sun,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  DARK_INK_PALETTE,
  HIGHLIGHTER_PALETTE,
  LIGHT_INK_PALETTE,
  type DrawTool,
  type PaperBackground,
} from '../core/canvas/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

type ActivePopover = 'size' | 'paper' | null;

const SIZE_CONFIG: Record<
  DrawTool,
  { readonly min: number; readonly max: number; readonly presets: readonly number[]; readonly label: string }
> = {
  pen: { min: 1.5, max: 20, presets: [2, 4, 8, 14], label: '钢笔粗细' },
  highlighter: { min: 10, max: 48, presets: [14, 22, 32, 42], label: '荧光笔宽度' },
  eraser: { min: 8, max: 56, presets: [12, 20, 32, 46], label: '橡皮擦直径' },
};

const PAPER_OPTIONS: readonly {
  readonly id: PaperBackground;
  readonly label: string;
  readonly Icon: typeof LayoutGrid;
}[] = [
  { id: 'blank', label: '空白', Icon: FileBlankIcon },
  { id: 'dots', label: '点阵', Icon: LayoutGrid },
  { id: 'grid', label: '方格', Icon: Grid3X3 },
  { id: 'ruled', label: '横线', Icon: Rows3 },
];

export function FloatingToolbar() {
  const theme = useCanvasStore((s) => s.theme);
  const activeTool = useCanvasStore((s) => s.activeTool);
  const penColor = useCanvasStore((s) => s.penColor);
  const highlighterColor = useCanvasStore((s) => s.highlighterColor);
  const toolSizes = useCanvasStore((s) => s.toolSizes);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const strokesCount = useCanvasStore((s) => s.strokes.length);
  const canUndo = useCanvasStore((s) => s.canUndo);
  const canRedo = useCanvasStore((s) => s.canRedo);
  const confirmBeforeClear = useCanvasStore((s) => s.confirmBeforeClear);
  const isFocusMode = useCanvasStore((s) => s.isFocusMode);

  const setTool = useCanvasStore((s) => s.setTool);
  const toggleFocusMode = useCanvasStore((s) => s.toggleFocusMode);
  const setActiveColor = useCanvasStore((s) => s.setActiveColor);
  const setToolSize = useCanvasStore((s) => s.setToolSize);
  const setPaperBackground = useCanvasStore((s) => s.setPaperBackground);
  const toggleTheme = useCanvasStore((s) => s.toggleTheme);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const clearCurrentPage = useCanvasStore((s) => s.clearCurrentPage);

  const [openPopover, setOpenPopover] = useState<ActivePopover>(null);
  const [clearArmed, setClearArmed] = useState(false);
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  const activePage = useMemo(
    () => pages.find((page) => page.id === activePageId),
    [pages, activePageId],
  );
  const currentBackground: PaperBackground = activePage?.background ?? 'dots';

  // Disarm inline clear confirmation automatically after 3 seconds or when strokes become 0
  useEffect(() => {
    if (!clearArmed) return;
    if (strokesCount === 0) {
      setClearArmed(false);
      return;
    }
    const timer = window.setTimeout(() => setClearArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [clearArmed, strokesCount]);

  // Close popovers when clicking outside the toolbar
  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (event: PointerEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(event.target as Node)) {
        setOpenPopover(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [openPopover]);

  const palette = useMemo(() => {
    if (activeTool === 'highlighter') {
      return HIGHLIGHTER_PALETTE;
    }
    return theme === 'dark' ? DARK_INK_PALETTE : LIGHT_INK_PALETTE;
  }, [activeTool, theme]);

  const activeColor = activeTool === 'highlighter' ? highlighterColor : penColor;
  const activeSize = toolSizes[activeTool];
  const sizeSpec = SIZE_CONFIG[activeTool];

  const CurrentPaperIcon =
    PAPER_OPTIONS.find((item) => item.id === currentBackground)?.Icon ?? LayoutGrid;

  const isColorActive = (swatch: string): boolean =>
    swatch.toLowerCase() === activeColor.toLowerCase();

  return (
    <div
      ref={toolbarRef}
      data-testid="floating-toolbar"
      className="pointer-events-auto relative max-w-full"
    >
      {/* Size Popover */}
      {openPopover === 'size' && (
        <div
          data-testid="size-popover"
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 z-40 w-60 rounded-2xl border border-zinc-200/90 bg-white/95 p-3.5 shadow-xl shadow-zinc-900/10 backdrop-blur-xl dark:border-zinc-700/80 dark:bg-zinc-900/95 dark:shadow-black/50"
        >
          <div className="flex items-center justify-between text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-2.5">
            <span>{sizeSpec.label}</span>
            <span className="tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
              {activeSize} px
            </span>
          </div>

          <div className="flex items-center justify-between gap-1.5 mb-3">
            {sizeSpec.presets.map((preset) => {
              const selected = Math.abs(activeSize - preset) < 0.5;
              const previewPx = Math.max(4, Math.min(20, preset * 0.65));
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setToolSize(activeTool, preset)}
                  aria-label={`粗细 ${preset} 像素`}
                  className={`flex-1 h-9 rounded-xl flex items-center justify-center transition-colors ${
                    selected
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
                  }`}
                >
                  <span
                    className="rounded-full bg-current"
                    style={{ width: previewPx, height: previewPx }}
                  />
                </button>
              );
            })}
          </div>

          <input
            type="range"
            aria-label={sizeSpec.label}
            min={sizeSpec.min}
            max={sizeSpec.max}
            step={0.5}
            value={activeSize}
            onChange={(e) => setToolSize(activeTool, Number(e.target.value))}
            className="tracemind-slider w-full bg-zinc-200 text-zinc-900 dark:bg-zinc-700 dark:text-zinc-100"
          />
        </div>
      )}

      {/* Paper Background Popover */}
      {openPopover === 'paper' && (
        <div
          data-testid="paper-popover"
          className="absolute bottom-full right-8 mb-3 z-40 rounded-2xl border border-zinc-200/90 bg-white/95 p-2 shadow-xl shadow-zinc-900/10 backdrop-blur-xl dark:border-zinc-700/80 dark:bg-zinc-900/95 dark:shadow-black/50"
        >
          <div className="px-2 py-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            纸张背景
          </div>
          <div className="grid grid-cols-2 gap-1.5 mt-1 w-44">
            {PAPER_OPTIONS.map(({ id, label, Icon }) => {
              const selected = currentBackground === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`paper-bg-${id}`}
                  onClick={() => {
                    setPaperBackground(id);
                    setOpenPopover(null);
                  }}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Pill Bar */}
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl border border-zinc-200/90 bg-white/90 text-zinc-800 shadow-lg shadow-zinc-900/10 backdrop-blur-xl transition-colors duration-200 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:text-zinc-100 dark:shadow-black/40 overflow-x-auto">
        {/* Drawing Tools + Ink Focus Lasso */}
        <div className="flex items-center gap-1" role="group" aria-label="绘图工具">
          <ToolButton
            active={activeTool === 'pen' && !isFocusMode}
            label="钢笔 (P)"
            testId="tool-pen"
            onClick={() => setTool('pen')}
          >
            <PenTool className="w-4 h-4" />
          </ToolButton>
          <ToolButton
            active={activeTool === 'highlighter' && !isFocusMode}
            label="荧光笔 (H)"
            testId="tool-highlighter"
            onClick={() => setTool('highlighter')}
          >
            <Highlighter className="w-4 h-4" />
          </ToolButton>
          <ToolButton
            active={activeTool === 'eraser' && !isFocusMode}
            label="橡皮擦 (E)"
            testId="tool-eraser"
            onClick={() => setTool('eraser')}
          >
            <Eraser className="w-4 h-4" />
          </ToolButton>
          <ToolButton
            active={isFocusMode}
            label="聚焦圈选 (快捷键 Q 切换或按住松开恢复)"
            testId="tool-focus"
            onClick={() => {
              setOpenPopover(null);
              toggleFocusMode();
            }}
          >
            <ScanSearch className={`w-4 h-4 ${isFocusMode ? 'text-cyan-400' : 'text-cyan-600 dark:text-cyan-400'}`} />
          </ToolButton>
        </div>

        <Divider />

        {/* Color Swatches (shown for Pen & Highlighter) or Focus Prompt Banner */}
        {isFocusMode ? (
          <>
            <div
              data-testid="focus-toolbar-badge"
              className="flex items-center gap-1.5 px-2 h-8 rounded-xl bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 text-[11px] font-medium whitespace-nowrap"
            >
              <span>圈选局部提问 · 免打字</span>
              <span className="text-[10px] px-1 py-0.5 rounded bg-cyan-500/15 font-mono">Q</span>
            </div>
            <Divider />
          </>
        ) : activeTool !== 'eraser' ? (
          <>
            <div className="flex items-center gap-1.5 px-1" role="group" aria-label="颜色选择">
              {palette.map((color) => {
                const selected = isColorActive(color);
                return (
                  <button
                    key={color}
                    type="button"
                    aria-label={`选择颜色 ${color}`}
                    onClick={() => setActiveColor(color)}
                    className={`w-5 h-5 rounded-full transition-transform border border-black/15 dark:border-white/20 ${
                      selected
                        ? 'scale-115 ring-2 ring-zinc-900 ring-offset-2 ring-offset-white dark:ring-zinc-100 dark:ring-offset-zinc-900'
                        : 'hover:scale-110'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                );
              })}

              <label
                title="自定义颜色"
                className="relative w-5 h-5 rounded-full cursor-pointer border border-zinc-300 dark:border-zinc-600 overflow-hidden hover:scale-110 transition-transform"
                style={{
                  background:
                    'conic-gradient(from 0deg, #ef4444, #eab308, #22c55e, #3b82f6, #a855f7, #ef4444)',
                }}
              >
                <input
                  type="color"
                  aria-label="自定义颜色"
                  value={activeColor}
                  onChange={(e) => setActiveColor(e.target.value)}
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
            </div>
            <Divider />
          </>
        ) : null}

        {/* Stroke Width Trigger */}
        {!isFocusMode && (
          <>
            <button
              type="button"
              data-testid="size-trigger"
              title={sizeSpec.label}
              aria-label={sizeSpec.label}
              onClick={() => setOpenPopover((prev) => (prev === 'size' ? null : 'size'))}
              className={`flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-xs font-medium transition-colors ${
                openPopover === 'size'
                  ? 'bg-zinc-200/80 text-zinc-900 dark:bg-zinc-700 dark:text-white'
                  : 'hover:bg-zinc-100 text-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              <span
                className="rounded-full shrink-0 border border-black/10 dark:border-white/15"
                style={{
                  width: Math.max(5, Math.min(16, activeSize * 0.55)),
                  height: Math.max(5, Math.min(16, activeSize * 0.55)),
                  backgroundColor:
                    activeTool === 'eraser'
                      ? theme === 'dark'
                        ? '#a1a1aa'
                        : '#71717a'
                      : activeColor,
                }}
              />
              <span className="tabular-nums">{activeSize}</span>
            </button>

            <Divider />
          </>
        )}

        {/* Undo / Redo / Clear */}
        <div className="flex items-center gap-0.5">
          <IconButton
            testId="action-undo"
            label="撤回 (Ctrl+Z)"
            disabled={!canUndo}
            onClick={undo}
          >
            <Undo2 className="w-4 h-4" />
          </IconButton>
          <IconButton
            testId="action-redo"
            label="重做 (Ctrl+Shift+Z)"
            disabled={!canRedo}
            onClick={redo}
          >
            <Redo2 className="w-4 h-4" />
          </IconButton>
          <button
            type="button"
            data-testid="action-clear"
            title={
              clearArmed
                ? '再次点击确认清空当前页（支持 Ctrl+Z 撤回）'
                : '清空当前页'
            }
            aria-label={clearArmed ? '确认清空当前页' : '清空当前页'}
            disabled={strokesCount === 0}
            onClick={() => {
              if (confirmBeforeClear && !clearArmed) {
                setClearArmed(true);
                return;
              }
              setClearArmed(false);
              clearCurrentPage();
            }}
            className={`h-8 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
              strokesCount === 0
                ? 'w-8 opacity-35 cursor-not-allowed text-zinc-400 dark:text-zinc-600'
                : clearArmed
                  ? 'px-2 gap-1 bg-rose-600 text-white text-[11px] font-medium shadow-xs hover:bg-rose-500'
                  : 'w-8 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            {clearArmed && <span className="whitespace-nowrap">确认清空</span>}
          </button>
        </div>

        <Divider />

        {/* Paper Background & Theme Toggle */}
        <div className="flex items-center gap-0.5">
          <IconButton
            testId="paper-bg-trigger"
            label="切换纸张背景"
            active={openPopover === 'paper'}
            onClick={() => setOpenPopover((prev) => (prev === 'paper' ? null : 'paper'))}
          >
            <CurrentPaperIcon className="w-4 h-4" />
          </IconButton>
          <IconButton
            testId="theme-toggle"
            label={theme === 'dark' ? '切换至亮色纸张' : '切换至暗色模式'}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </IconButton>
        </div>
      </div>
    </div>
  );
}

function Divider() {
  return <div className="w-px h-5 bg-zinc-200 dark:bg-zinc-700/80 shrink-0 mx-0.5" />;
}

interface ToolButtonProps {
  readonly active: boolean;
  readonly label: string;
  readonly testId: string;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}

function ToolButton({ active, label, testId, onClick, children }: ToolButtonProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
        active
          ? 'bg-zinc-900 text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-900'
          : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

interface IconButtonProps {
  readonly label: string;
  readonly testId: string;
  readonly disabled?: boolean;
  readonly active?: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}

function IconButton({
  label,
  testId,
  disabled = false,
  active = false,
  onClick,
  children,
}: IconButtonProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
        disabled
          ? 'opacity-35 cursor-not-allowed text-zinc-400 dark:text-zinc-600'
          : active
            ? 'bg-zinc-200/80 text-zinc-900 dark:bg-zinc-700 dark:text-white'
            : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}
