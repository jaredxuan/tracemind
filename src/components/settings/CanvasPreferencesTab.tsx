import { useEffect, useState } from 'react';
import { Moon, RotateCcw, Sun } from 'lucide-react';
import {
  PAGE_PAPER_PRESETS,
  STROKE_SMOOTHING_LIMITS,
  TOOL_SIZE_LIMITS,
  type PagePaperPreset,
  type PaperBackground,
} from '../../core/canvas/index.ts';
import type { NewPageBackgroundMode } from '../../core/storage/index.ts';
import { useAiTraceStore, type TracePlaybackSpeed } from '../../store/useAiTraceStore.ts';
import { useCanvasStore } from '../../store/useCanvasStore.ts';
import { SettingSliderRow, SettingToggleRow } from './SettingsControls.tsx';

const PAPER_BG_CHOICES: ReadonlyArray<{ readonly id: PaperBackground; readonly label: string }> = [
  { id: 'blank', label: '空白' },
  { id: 'dots', label: '点阵' },
  { id: 'grid', label: '方格' },
  { id: 'ruled', label: '横线' },
];

const NEW_PAGE_BG_OPTIONS: ReadonlyArray<{
  readonly id: NewPageBackgroundMode;
  readonly label: string;
}> = [
  { id: 'inherit', label: '跟随当前页样式' },
  { id: 'dots', label: '默认点阵纸' },
  { id: 'grid', label: '默认方格纸' },
  { id: 'ruled', label: '默认横线纸' },
  { id: 'blank', label: '默认空白纸' },
];

const PLAYBACK_SPEEDS: readonly TracePlaybackSpeed[] = [0.5, 1, 1.5, 2];

export interface CanvasPreferencesTabProps {
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly currentBg: PaperBackground;
  readonly onClose: () => void;
}

export function CanvasPreferencesTab({
  pageWidth,
  pageHeight,
  currentBg,
  onClose,
}: CanvasPreferencesTabProps) {
  const [resetDone, setResetDone] = useState(false);

  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);
  const setTraceOpacity = useAiTraceStore((s) => s.setTraceOpacity);
  const tracePlaybackSpeed = useAiTraceStore((s) => s.tracePlaybackSpeed);
  const setTracePlaybackSpeed = useAiTraceStore((s) => s.setTracePlaybackSpeed);
  const deviationThresholdPx = useAiTraceStore((s) => s.deviationThresholdPx);
  const setDeviationThresholdPx = useAiTraceStore((s) => s.setDeviationThresholdPx);
  const guidanceMode = useAiTraceStore((s) => s.guidanceMode);
  const setGuidanceMode = useAiTraceStore((s) => s.setGuidanceMode);

  const theme = useCanvasStore((s) => s.theme);
  const setTheme = useCanvasStore((s) => s.setTheme);
  const setPaperBackground = useCanvasStore((s) => s.setPaperBackground);
  const setPagePaperSize = useCanvasStore((s) => s.setPagePaperSize);
  const showReferenceGrid = useCanvasStore((s) => s.showReferenceGrid);
  const setShowReferenceGrid = useCanvasStore((s) => s.setShowReferenceGrid);
  const defaultNewPageBackground = useCanvasStore((s) => s.defaultNewPageBackground);
  const setDefaultNewPageBackground = useCanvasStore((s) => s.setDefaultNewPageBackground);

  const toolSizes = useCanvasStore((s) => s.toolSizes);
  const setToolSize = useCanvasStore((s) => s.setToolSize);
  const pressureSensitivity = useCanvasStore((s) => s.pressureSensitivity);
  const setPressureSensitivity = useCanvasStore((s) => s.setPressureSensitivity);
  const strokeSmoothing = useCanvasStore((s) => s.strokeSmoothing);
  const setStrokeSmoothing = useCanvasStore((s) => s.setStrokeSmoothing);
  const confirmBeforeClear = useCanvasStore((s) => s.confirmBeforeClear);
  const setConfirmBeforeClear = useCanvasStore((s) => s.setConfirmBeforeClear);
  const resetPreferencesToDefaults = useCanvasStore((s) => s.resetPreferencesToDefaults);

  useEffect(() => {
    if (!resetDone) return;
    const timer = window.setTimeout(() => setResetDone(false), 1800);
    return () => window.clearTimeout(timer);
  }, [resetDone]);

  return (
    <div
      role="tabpanel"
      data-testid="settings-panel-canvas"
      className="flex-1 min-h-0 flex flex-col overflow-hidden"
    >
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
        {/* Section 1: 纸张与主题 */}
        <section className="space-y-4">
          <div className="text-[11px] font-medium tracking-wider uppercase tm-subtle">
            纸张与主题
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs tm-muted">色彩主题</span>
            <div className="flex items-center gap-1 p-0.5 rounded-full bg-[var(--tm-surface-subtle)]">
              <button
                type="button"
                data-testid="settings-theme-light"
                onClick={() => setTheme('light')}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                  theme === 'light'
                    ? 'tm-pill-active'
                    : 'tm-muted hover:text-[var(--tm-ink)]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>米暖纸</span>
              </button>
              <button
                type="button"
                data-testid="settings-theme-dark"
                onClick={() => setTheme('dark')}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                  theme === 'dark'
                    ? 'tm-pill-active'
                    : 'tm-muted hover:text-[var(--tm-ink)]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>石板灰</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs tm-muted">
              <span>当前页规格</span>
              <span className="font-mono text-[10px] tm-subtle">
                {pageWidth}×{pageHeight}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(PAGE_PAPER_PRESETS) as PagePaperPreset[]).map((presetKey) => {
                const preset = PAGE_PAPER_PRESETS[presetKey];
                const isSelected =
                  Math.abs(pageWidth - preset.width) <= 2 &&
                  Math.abs(pageHeight - preset.height) <= 2;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    data-testid={`settings-paper-preset-${presetKey}`}
                    onClick={() => setPagePaperSize(preset.width, preset.height)}
                    className={`px-2 py-1.5 rounded-lg text-[10px] font-medium transition-colors ${
                      isSelected
                        ? 'tm-pill-active'
                        : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
                    }`}
                  >
                    {preset.label.split(' ')[0]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs tm-muted">当前页底纹</span>
            <div className="grid grid-cols-4 gap-1.5">
              {PAPER_BG_CHOICES.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`settings-paper-${opt.id}`}
                  onClick={() => setPaperBackground(opt.id)}
                  className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                    currentBg === opt.id
                      ? 'tm-pill-active'
                      : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="default-new-page-bg"
              className="block text-xs tm-muted"
            >
              新页面默认底纹
            </label>
            <select
              id="default-new-page-bg"
              data-testid="settings-default-new-bg"
              value={defaultNewPageBackground}
              onChange={(e) =>
                setDefaultNewPageBackground(e.target.value as NewPageBackgroundMode)
              }
              className="w-full px-2.5 py-1.5 rounded-lg border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
            >
              {NEW_PAGE_BG_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <SettingToggleRow
            testId="settings-reference-grid-toggle"
            label="显示 A1–J10 AI 坐标网格"
            checked={showReferenceGrid}
            onChange={setShowReferenceGrid}
          />
        </section>

        {/* Section 2: 书写笔触 */}
        <section className="space-y-4">
          <div className="text-[11px] font-medium tracking-wider uppercase tm-subtle">
            书写与笔触
          </div>

          <SettingSliderRow
            testId="settings-pen-size-slider"
            label="默认钢笔粗细"
            valueText={`${toolSizes.pen}px`}
            min={TOOL_SIZE_LIMITS.pen.min}
            max={TOOL_SIZE_LIMITS.pen.max}
            step={TOOL_SIZE_LIMITS.pen.step}
            value={toolSizes.pen}
            onChange={(val) => setToolSize('pen', val)}
          />

          <SettingSliderRow
            testId="settings-highlighter-size-slider"
            label="默认荧光笔宽度"
            valueText={`${toolSizes.highlighter}px`}
            min={TOOL_SIZE_LIMITS.highlighter.min}
            max={TOOL_SIZE_LIMITS.highlighter.max}
            step={TOOL_SIZE_LIMITS.highlighter.step}
            value={toolSizes.highlighter}
            onChange={(val) => setToolSize('highlighter', val)}
          />

          <SettingSliderRow
            testId="settings-eraser-size-slider"
            label="默认橡皮擦直径"
            valueText={`${toolSizes.eraser}px`}
            min={TOOL_SIZE_LIMITS.eraser.min}
            max={TOOL_SIZE_LIMITS.eraser.max}
            step={TOOL_SIZE_LIMITS.eraser.step}
            value={toolSizes.eraser}
            onChange={(val) => setToolSize('eraser', val)}
          />

          <SettingToggleRow
            testId="settings-pressure-toggle"
            label="压感与运笔动态笔锋"
            checked={pressureSensitivity}
            onChange={setPressureSensitivity}
          />

          <SettingSliderRow
            testId="settings-smoothing-slider"
            label="手抖平滑强度"
            valueText={`${Math.round(strokeSmoothing * 100)}%`}
            min={STROKE_SMOOTHING_LIMITS.min}
            max={STROKE_SMOOTHING_LIMITS.max}
            step={STROKE_SMOOTHING_LIMITS.step}
            value={strokeSmoothing}
            onChange={setStrokeSmoothing}
          />
        </section>

        {/* Section 3: AI 引导与练习 */}
        <section className="space-y-4 pt-5 border-t tm-divider">
          <div className="text-[11px] font-medium tracking-wider uppercase tm-subtle">
            AI 引导与练习
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs tm-muted">默认引导方式</span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="guidance-mode-standard"
                aria-pressed={guidanceMode === 'standard'}
                onClick={() => setGuidanceMode('standard')}
                className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                  guidanceMode === 'standard'
                    ? 'tm-pill-active'
                    : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
                }`}
              >
                标准直接模式
              </button>
              <button
                type="button"
                data-testid="guidance-mode-socratic"
                aria-pressed={guidanceMode === 'socratic'}
                onClick={() => setGuidanceMode('socratic')}
                className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                  guidanceMode === 'socratic'
                    ? 'tm-pill-active'
                    : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
                }`}
              >
                苏格拉底分阶引导
              </button>
            </div>
          </div>

          <SettingSliderRow
            testId="settings-deviation-threshold-slider"
            label="偏离容忍阈值"
            valueText={`${deviationThresholdPx}px`}
            min={8}
            max={36}
            step={2}
            value={deviationThresholdPx}
            onChange={setDeviationThresholdPx}
          />

          <SettingSliderRow
            testId="settings-trace-opacity-slider"
            label="引导层默认不透明度"
            valueText={`${Math.round(traceOpacity)}%`}
            min={15}
            max={100}
            step={1}
            value={traceOpacity}
            onChange={setTraceOpacity}
          />

          <div className="space-y-1.5">
            <span className="block text-xs tm-muted">演示倍速</span>
            <div className="grid grid-cols-4 gap-1.5">
              {PLAYBACK_SPEEDS.map((speed) => (
                <button
                  key={speed}
                  type="button"
                  data-testid={`settings-speed-${speed}`}
                  onClick={() => setTracePlaybackSpeed(speed)}
                  className={`py-1.5 rounded-lg text-[11px] font-mono font-medium transition-colors ${
                    tracePlaybackSpeed === speed
                      ? 'tm-pill-active'
                      : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
                  }`}
                >
                  {speed}x
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Section 4: 安全与默认设置 */}
        <section className="flex flex-col justify-between gap-4 pt-5 border-t tm-divider">
          <div className="space-y-4">
            <div className="text-[11px] font-medium tracking-wider uppercase tm-subtle">
              操作习惯
            </div>

            <SettingToggleRow
              testId="settings-confirm-clear-toggle"
              label="清空画布前再次确认"
              checked={confirmBeforeClear}
              onChange={setConfirmBeforeClear}
            />
          </div>

          <div className="pt-3 border-t tm-divider flex items-center justify-between gap-2">
            <span className="text-[11px] tm-subtle">
              {resetDone ? '已恢复默认值' : '自动保存至本地'}
            </span>
            <button
              type="button"
              data-testid="settings-reset-defaults"
              onClick={() => {
                resetPreferencesToDefaults();
                setResetDone(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-[11px] font-medium tm-muted hover:text-[var(--tm-ink)] transition-colors shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>恢复默认</span>
            </button>
          </div>
        </section>
      </div>

      {/* Canvas Tab Footer */}
      <div className="px-6 py-3 border-t tm-divider flex items-center justify-end shrink-0">
        <button
          type="button"
          data-testid="settings-canvas-done"
          onClick={onClose}
          className="px-4 py-1.5 rounded-full tm-pill-active text-xs font-medium hover:opacity-90 transition-opacity"
        >
          完成
        </button>
      </div>
    </div>
  );
}
