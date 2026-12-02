import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronUp,
  Circle,
  Eraser,
  File as FileBlankIcon,
  Grid3X3,
  Highlighter,
  ImagePlus,
  LayoutGrid,
  Minus,
  Moon,
  MousePointer2,
  PenTool,
  Redo2,
  Rows3,
  ScanSearch,
  Square,
  Sun,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import {
  DARK_INK_PALETTE,
  HIGHLIGHTER_PALETTE,
  LIGHT_INK_PALETTE,
  isShapeTool,
  isSupportedImageFile,
  normalizeImportedImageFile,
  type DrawTool,
  type PaperBackground,
  type ShapeKind,
} from '../core/canvas/index.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';

type ActivePopover = 'size' | 'paper' | 'shape' | null;

interface SizeSpec {
  readonly min: number;
  readonly max: number;
  readonly presets: readonly number[];
  readonly label: string;
}

const PEN_SIZE_SPEC: SizeSpec = {
  min: 1.5,
  max: 20,
  presets: [2, 4, 8, 14],
  label: '钢笔粗细',
};

const HIGHLIGHTER_SIZE_SPEC: SizeSpec = {
  min: 10,
  max: 48,
  presets: [14, 22, 32, 42],
  label: '荧光笔宽度',
};

const ERASER_SIZE_SPEC: SizeSpec = {
  min: 8,
  max: 56,
  presets: [12, 20, 32, 46],
  label: '橡皮擦直径',
};

const SHAPE_SIZE_SPEC: SizeSpec = {
  min: 1.5,
  max: 16,
  presets: [2, 3, 5, 8],
  label: '图形线宽',
};

function resolveSizeSpec(tool: DrawTool): SizeSpec {
  if (tool === 'highlighter') return HIGHLIGHTER_SIZE_SPEC;
  if (tool === 'eraser') return ERASER_SIZE_SPEC;
  if (isShapeTool(tool)) return SHAPE_SIZE_SPEC;
  return PEN_SIZE_SPEC;
}

const SHAPE_OPTIONS: readonly {
  readonly id: ShapeKind;
  readonly label: string;
  readonly shortcut: string;
  readonly Icon: typeof Square;
}[] = [
  { id: 'rect', label: '矩形', shortcut: 'R', Icon: Square },
  { id: 'ellipse', label: '椭圆 / 圆', shortcut: 'O', Icon: Circle },
  { id: 'line', label: '直线', shortcut: 'L', Icon: Minus },
  { id: 'arrow', label: '箭头', shortcut: 'A', Icon: ArrowUpRight },
];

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
  const lastShapeTool = useCanvasStore((s) => s.lastShapeTool);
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
  const hasActiveAiSession = useAiTraceStore((s) =>
    Boolean(activePageId && s.sessionsByPage[activePageId]),
  );

  const setTool = useCanvasStore((s) => s.setTool);
  const toggleFocusMode = useCanvasStore((s) => s.toggleFocusMode);
  const setActiveColor = useCanvasStore((s) => s.setActiveColor);
  const setToolSize = useCanvasStore((s) => s.setToolSize);
  const setPaperBackground = useCanvasStore((s) => s.setPaperBackground);
  const toggleTheme = useCanvasStore((s) => s.toggleTheme);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const clearCurrentPage = useCanvasStore((s) => s.clearCurrentPage);
  const importPageImage = useCanvasStore((s) => s.importPageImage);

  const [openPopover, setOpenPopover] = useState<ActivePopover>(null);
  const [clearArmed, setClearArmed] = useState(false);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const importImageInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportImageChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !isSupportedImageFile(file)) {
      return;
    }
    try {
      const normalized = await normalizeImportedImageFile(file);
      importPageImage(normalized);
    } catch {
      // Ignore corrupt/unreadable image files silently
    }
  };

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
  const activeSize =
    activeTool === 'highlighter'
      ? toolSizes.highlighter
      : activeTool === 'eraser'
        ? toolSizes.eraser
        : isShapeTool(activeTool)
          ? (toolSizes.shape ?? toolSizes.pen)
          : toolSizes.pen;
  const sizeSpec = resolveSizeSpec(activeTool);
  const activeShapeKind: ShapeKind = isShapeTool(activeTool) ? activeTool : lastShapeTool;
  const ActiveShapeIcon =
    SHAPE_OPTIONS.find((item) => item.id === activeShapeKind)?.Icon ?? Square;
  const hideColorBar = isFocusMode || activeTool === 'eraser' || activeTool === 'select';
  const hideSizeTrigger = isFocusMode || activeTool === 'select' || activeTool === 'text';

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
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 z-40 w-60 rounded-2xl tm-glass p-3.5"
        >
          <div className="flex items-center justify-between text-xs font-medium tm-muted mb-2.5">
            <span>{sizeSpec.label}</span>
            <span className="tabular-nums font-medium text-[var(--tm-ink)]">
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
                      ? 'tm-pill-active'
                      : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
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
            className="tracemind-slider w-full bg-[var(--tm-border-strong)] text-[var(--tm-ink)]"
          />
        </div>
      )}

      {/* Paper Background Popover */}
      {openPopover === 'paper' && (
        <div
          data-testid="paper-popover"
          className="absolute bottom-full right-8 mb-2.5 z-40 rounded-2xl tm-glass p-2"
        >
          <div className="px-2 py-1 text-[11px] font-medium tm-muted">
            纸张纹理
          </div>
          <div className="grid grid-cols-2 gap-1 mt-1 w-44">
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
                      ? 'tm-pill-active'
                      : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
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

      {/* Shape Primitive Picker Popover */}
      {openPopover === 'shape' && (
        <div
          data-testid="shape-popover"
          className="absolute bottom-full left-24 mb-2.5 z-40 rounded-2xl tm-glass p-1.5"
        >
          <div className="grid grid-cols-2 gap-1 w-44">
            {SHAPE_OPTIONS.map(({ id, label, shortcut, Icon }) => {
              const selected = !isFocusMode && activeTool === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`tool-${id}`}
                  onClick={() => {
                    setTool(id);
                    setOpenPopover(null);
                  }}
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    selected
                      ? 'tm-pill-active'
                      : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </span>
                  <kbd className="text-[10px] opacity-55 font-mono">{shortcut}</kbd>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Pill Bar */}
      <div className="flex items-center gap-1 px-2 py-1 rounded-full tm-glass transition-colors duration-200 overflow-x-auto">
        {/* Selection, Ink, Shapes, Text, Eraser, Focus, Image */}
        <div className="flex items-center gap-0.5" role="group" aria-label="绘图工具">
          <ToolButton
            active={activeTool === 'select' && !isFocusMode}
            label="选择与编辑 (V)"
            testId="tool-select"
            onClick={() => {
              setOpenPopover(null);
              setTool('select');
            }}
          >
            <MousePointer2 className="w-4 h-4" />
          </ToolButton>
          <ToolButton
            active={activeTool === 'pen' && !isFocusMode}
            label="钢笔 (P · 长按停顿可整形)"
            testId="tool-pen"
            onClick={() => {
              setOpenPopover(null);
              setTool('pen');
            }}
          >
            <PenTool className="w-4 h-4" />
          </ToolButton>
          <ToolButton
            active={activeTool === 'highlighter' && !isFocusMode}
            label="荧光笔 (H)"
            testId="tool-highlighter"
            onClick={() => {
              setOpenPopover(null);
              setTool('highlighter');
            }}
          >
            <Highlighter className="w-4 h-4" />
          </ToolButton>

          {/* Shape Primitive Split Button */}
          <div className="flex items-center">
            <ToolButton
              active={isShapeTool(activeTool) && !isFocusMode}
              label="图形工具 (R/O/L/A · 按住 Shift 正形/吸附)"
              testId="tool-shape-trigger"
              onClick={() => {
                if (isShapeTool(activeTool) && !isFocusMode) {
                  setOpenPopover((prev) => (prev === 'shape' ? null : 'shape'));
                } else {
                  setTool(activeShapeKind);
                  setOpenPopover('shape');
                }
              }}
            >
              <ActiveShapeIcon className="w-4 h-4" />
            </ToolButton>
            <button
              type="button"
              data-testid="shape-menu-trigger"
              title="选择图形 (矩形 / 椭圆 / 直线 / 箭头)"
              aria-label="选择图形类型"
              onClick={() => setOpenPopover((prev) => (prev === 'shape' ? null : 'shape'))}
              className={`w-4 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                openPopover === 'shape'
                  ? 'bg-[var(--tm-surface-subtle)] text-[var(--tm-ink)]'
                  : 'tm-subtle hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
              }`}
            >
              <ChevronUp
                className={`w-3 h-3 transition-transform ${
                  openPopover === 'shape' ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          <ToolButton
            active={activeTool === 'text' && !isFocusMode}
            label="文字工具 (T)"
            testId="tool-text"
            onClick={() => {
              setOpenPopover(null);
              setTool('text');
            }}
          >
            <Type className="w-4 h-4" />
          </ToolButton>
          <ToolButton
            active={activeTool === 'eraser' && !isFocusMode}
            label="橡皮擦 (E)"
            testId="tool-eraser"
            onClick={() => {
              setOpenPopover(null);
              setTool('eraser');
            }}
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
            <ScanSearch className="w-4 h-4" />
          </ToolButton>
          <IconButton
            testId="tool-import-image"
            label="导入截图 / 图片 (支持 Ctrl+V 粘贴或拖入画布)"
            onClick={() => {
              setOpenPopover(null);
              importImageInputRef.current?.click();
            }}
          >
            <ImagePlus className="w-4 h-4" />
          </IconButton>
          <input
            ref={importImageInputRef}
            type="file"
            accept="image/*"
            data-testid="import-image-input"
            onChange={(e) => void handleImportImageChange(e)}
            className="hidden"
          />
        </div>

        <Divider />

        {/* Color Swatches (curated 4 studio ink colors + custom wheel) or Focus Banner */}
        {isFocusMode ? (
          <>
            <div
              data-testid="focus-toolbar-badge"
              className="flex items-center gap-1.5 px-2.5 h-8 rounded-full tm-studio-badge text-[11px] font-medium whitespace-nowrap"
            >
              <span>圈选提问</span>
              <kbd className="text-[10px] opacity-75 font-mono">Q</kbd>
            </div>
            <Divider />
          </>
        ) : !hideColorBar ? (
          <>
            <div className="flex items-center gap-1.5 px-1" role="group" aria-label="颜色选择">
              {palette.slice(0, 4).map((color) => {
                const selected = isColorActive(color);
                return (
                  <button
                    key={color}
                    type="button"
                    aria-label={`选择颜色 ${color}`}
                    onClick={() => setActiveColor(color)}
                    className={`w-4 h-4 rounded-full transition-transform border border-[var(--tm-border-strong)] ${
                      selected
                        ? 'scale-115 ring-[1.5px] ring-[var(--tm-ink)] ring-offset-2 ring-offset-[var(--tm-surface-solid)]'
                        : 'hover:scale-110'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                );
              })}

              <label
                title="自定义颜色"
                className="relative w-4 h-4 rounded-full cursor-pointer border border-[var(--tm-border-strong)] overflow-hidden hover:scale-110 transition-transform"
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
        {!hideSizeTrigger && (
          <>
            <button
              type="button"
              data-testid="size-trigger"
              title={sizeSpec.label}
              aria-label={sizeSpec.label}
              onClick={() => setOpenPopover((prev) => (prev === 'size' ? null : 'size'))}
              className={`flex items-center gap-1.5 h-8 px-2.5 rounded-full text-xs font-medium transition-colors ${
                openPopover === 'size'
                  ? 'bg-[var(--tm-surface-subtle)] text-[var(--tm-ink)]'
                  : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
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
            disabled={strokesCount === 0 && !hasActiveAiSession}
            onClick={() => {
              if (confirmBeforeClear && !clearArmed) {
                setClearArmed(true);
                return;
              }
              setClearArmed(false);
              clearCurrentPage();
            }}
            className={`h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
              strokesCount === 0 && !hasActiveAiSession
                ? 'w-8 opacity-35 cursor-not-allowed tm-subtle'
                : clearArmed
                  ? 'px-2.5 gap-1 bg-rose-600 text-white text-[11px] font-medium hover:bg-rose-500'
                  : 'w-8 tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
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
              <Sun className="w-4 h-4" />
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
  return <div className="w-px h-4 bg-[var(--tm-border)] shrink-0 mx-0.5" />;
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
      className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
        active
          ? 'tm-pill-active'
          : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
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
      className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
        disabled
          ? 'opacity-35 cursor-not-allowed tm-subtle'
          : active
            ? 'bg-[var(--tm-surface-subtle)] text-[var(--tm-ink)]'
            : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
      }`}
    >
      {children}
    </button>
  );
}
