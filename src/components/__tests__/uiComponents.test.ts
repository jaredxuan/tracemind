import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createDefaultPage } from '../../core/storage/index.ts';
import { analyzeInkFocusLasso } from '../../core/vision/index.ts';
import { AiPromptBar } from '../AiPromptBar.tsx';
import { AiScanBar } from '../AiScanBar.tsx';
import { CanvasSelectionOverlay } from '../CanvasSelectionOverlay.tsx';
import { CanvasTextEditor } from '../CanvasTextEditor.tsx';
import { EmptyCanvasHint } from '../EmptyCanvasHint.tsx';
import { FloatingToolbar } from '../FloatingToolbar.tsx';
import { InkFocusOverlay } from '../InkFocusOverlay.tsx';
import { PageImageOverlay } from '../PageImageOverlay.tsx';
import { PageSwitcher } from '../PageSwitcher.tsx';
import { SaveStatusIndicator } from '../SaveStatusIndicator.tsx';
import { RichMathText } from '../RichMathText.tsx';
import { TraceAnchorPinsOverlay } from '../TraceAnchorPinsOverlay.tsx';
import { TraceFollowUpList } from '../TraceFollowUpList.tsx';
import { TraceMagnifierLoupe } from '../TraceMagnifierLoupe.tsx';
import { TraceStepCardList } from '../TraceStepCardList.tsx';
import { AiProviderSettingsTab } from '../settings/AiProviderSettingsTab.tsx';
import { CanvasPreferencesTab } from '../settings/CanvasPreferencesTab.tsx';
import { WorkspaceExportTab } from '../workspace/WorkspaceExportTab.tsx';
import { WorkspaceFilesTab } from '../workspace/WorkspaceFilesTab.tsx';
import { WorkspacePageCard } from '../workspace/WorkspacePageCard.tsx';
import {
  PAPER_THEMES,
  STROKE_SMOOTHING_LIMITS,
  TOOL_SIZE_LIMITS,
  createShapeStroke,
  createTextStroke,
  pickContrastingInkColor,
} from '../../core/canvas/index.ts';
import { SettingsModal } from '../SettingsModal.tsx';
import { useAiTraceStore } from '../../store/useAiTraceStore.ts';
import { buildSocraticDemoPreset } from '../../core/demo/index.ts';

describe('UI Component DOM Structure & Modular Rendering Tests', () => {
  it('renders FloatingToolbar object & screenshot tools, SelectionOverlay handles, and CanvasTextEditor', () => {
    const toolbarHtml = renderToStaticMarkup(createElement(FloatingToolbar));
    expect(toolbarHtml).toContain('data-testid="tool-select"');
    expect(toolbarHtml).toContain('data-testid="tool-shape-trigger"');
    expect(toolbarHtml).toContain('data-testid="shape-menu-trigger"');
    expect(toolbarHtml).toContain('data-testid="tool-text"');
    expect(toolbarHtml).toContain('data-testid="tool-import-image"');
    expect(toolbarHtml).toContain('data-testid="import-image-input"');
    expect(toolbarHtml).toContain('data-testid="tool-focus"');

    const rectStroke = createShapeStroke({
      pageId: 'p1',
      kind: 'rect',
      start: { x: 40, y: 40 },
      end: { x: 180, y: 120 },
      color: '#18181b',
      strokeWidth: 3,
    });
    const rectSelHtml = renderToStaticMarkup(
      createElement(CanvasSelectionOverlay, {
        selectedStrokes: [rectStroke],
        viewport: { scale: 1, offsetX: 0, offsetY: 0 },
        theme: 'light',
        onPreviewTransforms: () => undefined,
        onCommitTransforms: () => undefined,
        onDuplicateSelected: () => undefined,
        onDeleteSelected: () => undefined,
        onEditTextStroke: () => undefined,
      }),
    );
    expect(rectSelHtml).toContain('data-testid="selection-overlay"');
    expect(rectSelHtml).toContain('data-testid="selection-handle-nw"');
    expect(rectSelHtml).toContain('data-testid="selection-handle-se"');
    expect(rectSelHtml).toContain('data-testid="selection-toggle-fill"');
    expect(rectSelHtml).toContain('data-testid="selection-duplicate"');
    expect(rectSelHtml).toContain('data-testid="selection-delete"');

    const arrowStroke = createShapeStroke({
      pageId: 'p1',
      kind: 'arrow',
      start: { x: 20, y: 20 },
      end: { x: 160, y: 90 },
      color: '#18181b',
      strokeWidth: 3,
    });
    const arrowSelHtml = renderToStaticMarkup(
      createElement(CanvasSelectionOverlay, {
        selectedStrokes: [arrowStroke],
        viewport: { scale: 1, offsetX: 0, offsetY: 0 },
        theme: 'light',
        onPreviewTransforms: () => undefined,
        onCommitTransforms: () => undefined,
        onDuplicateSelected: () => undefined,
        onDeleteSelected: () => undefined,
        onEditTextStroke: () => undefined,
      }),
    );
    expect(arrowSelHtml).toContain('data-testid="selection-handle-start"');
    expect(arrowSelHtml).toContain('data-testid="selection-handle-end"');

    const textStroke = createTextStroke({
      pageId: 'p1',
      text: 'Hello',
      x: 100,
      y: 100,
      fontSize: 18,
      color: '#18181b',
    });
    const textSelHtml = renderToStaticMarkup(
      createElement(CanvasSelectionOverlay, {
        selectedStrokes: [textStroke],
        viewport: { scale: 1, offsetX: 0, offsetY: 0 },
        theme: 'light',
        onPreviewTransforms: () => undefined,
        onCommitTransforms: () => undefined,
        onDuplicateSelected: () => undefined,
        onDeleteSelected: () => undefined,
        onEditTextStroke: () => undefined,
      }),
    );
    expect(textSelHtml).toContain('data-testid="selection-edit-text"');

    const editorHtml = renderToStaticMarkup(
      createElement(CanvasTextEditor, {
        draft: {
          strokeId: null,
          pageX: 120,
          pageY: 120,
          initialText: 'Notes',
          fontSize: 18,
          color: '#18181b',
          align: 'left',
        },
        viewport: { scale: 1, offsetX: 0, offsetY: 0 },
        theme: 'light',
        onCommit: () => undefined,
        onCancel: () => undefined,
      }),
    );
    expect(editorHtml).toContain('data-testid="canvas-text-editor"');

    const overlayHtml = renderToStaticMarkup(
      createElement(PageImageOverlay, {
        image: {
          id: 'img-1',
          dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          naturalWidth: 800,
          naturalHeight: 600,
          x: 100,
          y: 80,
          width: 400,
          height: 300,
          opacity: 0.9,
          importedAt: 1000,
        },
        viewport: { scale: 1, offsetX: 0, offsetY: 0 },
        onUpdateTransform: () => undefined,
        onFit: () => undefined,
        onRemove: () => undefined,
        onDone: () => undefined,
      }),
    );

    expect(overlayHtml).toContain('data-testid="page-image-edit-frame"');
    expect(overlayHtml).toContain('data-testid="image-resize-handle"');
    expect(overlayHtml).toContain('data-testid="image-edit-done"');
  });

  it('renders InkFocusOverlay SVG lasso with page clipPath and zero-typing action pill', () => {
    const selection = analyzeInkFocusLasso(
      [
        { x: 140, y: 100 },
        { x: 380, y: 100 },
        { x: 380, y: 260 },
        { x: 140, y: 260 },
        { x: 140, y: 100 },
      ],
      {
        canvasWidth: 1280,
        canvasHeight: 720,
      },
    );
    expect(selection).not.toBeNull();

    const html = renderToStaticMarkup(
      createElement(InkFocusOverlay, {
        focusDraftPoints: [],
        focusSelection: selection,
        viewport: { scale: 1, offsetX: 40, offsetY: 50 },
        viewportSize: { width: 1440, height: 900 },
        pageWidth: 1280,
        pageHeight: 720,
        onSelectAction: () => undefined,
        onCancelSelection: () => undefined,
      }),
    );

    expect(html).toContain('data-testid="ink-focus-layer"');
    expect(html).toContain('ink-focus-page-clip');
    expect(html).toContain('data-testid="ink-focus-action-bar"');
    expect(html).toContain('data-testid="focus-action-socratic"');
    expect(html).toContain('data-testid="focus-action-direct"');
    expect(html).toContain(selection!.gridRangeLabel);
  });

  it('renders AiProviderSettingsTab and clean CanvasPreferencesTab without heatzone clutter', () => {
    const aiHtml = renderToStaticMarkup(
      createElement(AiProviderSettingsTab, {
        initialProvider: 'gemini',
        activePageId: 'page-1',
        pageWidth: 1280,
        pageHeight: 720,
        baselineStrokeIds: [],
        onClose: () => undefined,
      }),
    );
    expect(aiHtml).toContain('data-testid="settings-panel-ai"');
    expect(aiHtml).toContain('data-testid="settings-remember-keys"');
    expect(aiHtml).toContain('data-testid="api-key-clear-all"');
    expect(aiHtml).toContain('data-testid="load-demo-trace"');
    expect(aiHtml).toContain('data-testid="api-key-save"');

    const canvasHtml = renderToStaticMarkup(
      createElement(CanvasPreferencesTab, {
        pageWidth: 1280,
        pageHeight: 720,
        currentBg: 'dots',
        onClose: () => undefined,
      }),
    );
    expect(canvasHtml).toContain('data-testid="settings-panel-canvas"');
    expect(canvasHtml).toContain('data-testid="settings-paper-preset-a4-portrait"');
    expect(canvasHtml).toContain('data-testid="guidance-mode-standard"');
    expect(canvasHtml).toContain('data-testid="guidance-mode-socratic"');
    expect(canvasHtml).toContain('1280×720');
    expect(canvasHtml).toContain('88%');
    expect(canvasHtml).not.toContain('8800%');
    expect(canvasHtml).toContain('data-testid="settings-trace-opacity-slider"');
    expect(canvasHtml).toContain('min="15"');
    expect(canvasHtml).toContain('max="100"');
    expect(canvasHtml).not.toContain('telemetry');
  });

  it('renders minimalist top chrome, empty canvas hint, workspace views, and streamlined prompt bar', () => {
    const samplePage = createDefaultPage(0, '几何笔记', 'dots', null, 1280, 720);

    const filesHtml = renderToStaticMarkup(
      createElement(WorkspaceFilesTab, {
        allStrokesByPage: { [samplePage.id]: [] },
        initialNewFileBg: 'dots',
        initialNewFileFolderId: '',
        onUpdateAllStrokes: () => undefined,
        onExportAllWorkspaceJson: async () => undefined,
        onSelectPageForExport: () => undefined,
        onStatusBanner: () => undefined,
        onCloseModal: () => undefined,
      }),
    );
    expect(filesHtml).toContain('data-testid="new-file-paper-select"');
    expect(filesHtml).toContain('data-testid="new-file-create-submit"');

    const cardHtml = renderToStaticMarkup(
      createElement(WorkspacePageCard, {
        page: samplePage,
        isActive: true,
        strokeCount: 4,
        hasAiSession: false,
        thumbUrl: '',
        folders: [],
        canDelete: true,
        isConfirmDelete: false,
        onOpenPage: () => undefined,
        onRenamePage: async () => undefined,
        onMoveToFolder: async () => undefined,
        onDuplicatePage: () => undefined,
        onExportPage: () => undefined,
        onRequestDelete: () => undefined,
        onConfirmDelete: () => undefined,
        onCancelDelete: () => undefined,
      }),
    );
    expect(cardHtml).toContain(`data-testid="manager-page-card-${samplePage.id}"`);
    expect(cardHtml).toContain('1280×720');

    const exportHtml = renderToStaticMarkup(
      createElement(WorkspaceExportTab, {
        exportPageId: samplePage.id,
        allStrokesByPage: { [samplePage.id]: [] },
        onChangeExportPageId: () => undefined,
        onExportAllWorkspaceJson: async () => undefined,
        onStatusBanner: () => undefined,
      }),
    );
    expect(exportHtml).toContain('data-testid="export-download-button"');
    expect(exportHtml).toContain('data-testid="export-format-svg"');

    const switcherHtml = renderToStaticMarkup(createElement(PageSwitcher));
    expect(switcherHtml).toContain('data-testid="page-switcher-trigger"');
    expect(switcherHtml).not.toContain('体验 v1.1 演示');
    expect(switcherHtml).not.toContain('data-testid="launch-v11-demo-button"');

    const scanBarHtml = renderToStaticMarkup(createElement(AiScanBar));
    expect(scanBarHtml).toContain('data-testid="ai-mode-trigger"');
    expect(scanBarHtml).toContain('data-testid="ai-scan-button"');

    const saveStatusHtml = renderToStaticMarkup(createElement(SaveStatusIndicator));
    expect(saveStatusHtml).toContain('data-testid="save-status"');
    expect(saveStatusHtml).not.toContain('已本地保存');

    const promptHtml = renderToStaticMarkup(createElement(AiPromptBar));
    expect(promptHtml).toContain('data-testid="ai-prompt-bar"');
    expect(promptHtml).toContain('data-testid="ai-prompt-input"');
    expect(promptHtml).not.toContain('data-testid="guidance-mode-socratic"');

    const emptyHintHtml = renderToStaticMarkup(createElement(EmptyCanvasHint));
    expect(emptyHintHtml).toContain('data-testid="empty-canvas-hint"');
    expect(emptyHintHtml).toContain('data-testid="empty-hint-import"');
    expect(emptyHintHtml).toContain('data-testid="empty-hint-demo"');
    expect(emptyHintHtml).not.toContain('Ctrl+V');

    expect(PAPER_THEMES.light.fill).toBe('#f9f5ec');
    expect(PAPER_THEMES.light.desk).toBe('#eae5dc');
    expect(PAPER_THEMES.dark.fill).toBe('#1e2126');
    expect(PAPER_THEMES.dark.desk).toBe('#15171a');
  });

  it('renders numbered callout anchors, magnifier loupe, and linked step cards', () => {
    const pageId = 'test-anchor-page';
    const scenario = buildSocraticDemoPreset(pageId, 1280, 720);
    const anchors = scenario.scanResult.traceAnchors ?? [];
    expect(anchors).toHaveLength(3);

    const anchorsHtml = renderToStaticMarkup(
      createElement(TraceAnchorPinsOverlay, {
        anchors,
        anchorOffsets: { [anchors[0]!.id]: { dx: 12, dy: -8 } },
        activeStepHighlight: 0,
        pinnedStepIndex: 0,
        viewport: { scale: 1, offsetX: 0, offsetY: 0 },
        theme: 'light',
        defaultStrokeColor: '#0284c7',
        onHoverStep: () => undefined,
        onTogglePinStep: () => undefined,
        onAnchorOffsetChange: () => undefined,
      }),
    );
    expect(anchorsHtml).toContain('data-testid="trace-anchor-0"');
    expect(anchorsHtml).toContain('data-testid="trace-anchor-1"');
    expect(anchorsHtml).toContain('data-testid="trace-anchor-2"');
    expect(anchorsHtml).toContain('data-testid="trace-anchor-callout-0"');

    const loupeHtml = renderToStaticMarkup(
      createElement(TraceMagnifierLoupe, {
        anchor: anchors[0]!,
        anchorOffset: { dx: 12, dy: -8 },
        viewport: { scale: 1, offsetX: 0, offsetY: 0 },
        viewportSize: { width: 1280, height: 720 },
        pageWidth: 1280,
        pageHeight: 720,
        theme: 'light',
        vectorPaths: scenario.scanResult.tracePaths,
        vectorOffset: { dx: 0, dy: 0 },
        vectorVisible: true,
        defaultColor: '#0284c7',
      }),
    );
    expect(loupeHtml).toContain('data-testid="trace-magnifier-loupe"');
    expect(loupeHtml).toContain('2.2x ·');

    const mathCardsHtml = renderToStaticMarkup(
      createElement(TraceStepCardList, {
        cards: [
          {
            ...anchors.map((a, idx) => ({
              index: idx,
              stepIndex: a.stepIndex,
              number: a.number,
              title: a.title,
              detail: '推导结果：$AH = \\frac{AB}{\\sqrt{2}} = 6$',
              gridCell: 'E6',
              color: a.color ?? '#0284c7',
            }))[0]!,
          },
          ...anchors.slice(1).map((a, idx) => ({
            index: idx + 1,
            stepIndex: a.stepIndex,
            number: a.number,
            title: a.title,
            detail: a.detail,
            gridCell: 'E6',
            color: a.color ?? '#0284c7',
          })),
        ],
        activeFocusStep: 0,
        pinnedStepIndex: 0,
        theme: 'light',
        onHoverStep: () => undefined,
        onSelectStep: () => undefined,
        onAskStep: () => undefined,
      }),
    );
    expect(mathCardsHtml).toContain('data-testid="trace-step-list"');
    expect(mathCardsHtml).toContain('data-testid="trace-step-item-0"');
    expect(mathCardsHtml).toContain('data-testid="step-followup-btn-0"');
    expect(mathCardsHtml).toContain('class="katex"');
    expect(mathCardsHtml).toContain('锁定破题落点');
    expect(mathCardsHtml).toContain('E6');

    const richDiagnosisHtml = renderToStaticMarkup(
      createElement(RichMathText, {
        text: '**总览**：关键高线公式为\n\n$$AH = \\frac{AB}{\\sqrt{2}} = 6$$',
      }),
    );
    expect(richDiagnosisHtml).toContain('data-testid="rich-math-block"');
    expect(richDiagnosisHtml).toContain('class="katex"');

    const followUpHtml = renderToStaticMarkup(
      createElement(TraceFollowUpList, {
        history: [
          {
            id: 'u1',
            role: 'user',
            text: '为什么高等于 6？',
            anchorNumber: 1,
            createdAt: 101,
          },
          {
            id: 'a1',
            role: 'assistant',
            text: '因为 $6\\sqrt{2} / \\sqrt{2} = 6$。',
            anchorNumber: 1,
            createdAt: 102,
          },
        ],
      }),
    );
    expect(followUpHtml).toContain('data-testid="followup-history-panel"');
    expect(followUpHtml).toContain('data-testid="followup-turn-user"');
    expect(followUpHtml).toContain('data-testid="followup-turn-assistant"');
    expect(followUpHtml).toContain('①');
    expect(followUpHtml).toContain('class="katex"');

    // Verify high-contrast anchor numeral polarity & unified slider ranges
    expect(pickContrastingInkColor('#f4f4f5')).toBe('#18181b');
    expect(pickContrastingInkColor('#fde047')).toBe('#18181b');
    expect(pickContrastingInkColor('#0284c7')).toBe('#ffffff');

    const darkHighlightAnchorsHtml = renderToStaticMarkup(
      createElement(TraceAnchorPinsOverlay, {
        anchors: [
          {
            ...anchors[0]!,
            color: '#18181b',
          },
        ],
        activeStepHighlight: 0,
        pinnedStepIndex: 0,
        viewport: { scale: 1, offsetX: 0, offsetY: 0 },
        theme: 'dark',
        defaultStrokeColor: '#f4f4f5',
        onHoverStep: () => undefined,
        onTogglePinStep: () => undefined,
        onAnchorOffsetChange: () => undefined,
      }),
    );
    expect(darkHighlightAnchorsHtml).toContain('color:#18181b');

    expect(loupeHtml).toContain('z-[35]');

    const canvasPrefsHtml = renderToStaticMarkup(
      createElement(CanvasPreferencesTab, {
        pageWidth: 1280,
        pageHeight: 720,
        currentBg: 'dots',
        onClose: () => undefined,
      }),
    );
    expect(canvasPrefsHtml).toContain(`min="${STROKE_SMOOTHING_LIMITS.min}"`);
    expect(canvasPrefsHtml).toContain(`max="${STROKE_SMOOTHING_LIMITS.max}"`);
    expect(canvasPrefsHtml).toContain(`min="${TOOL_SIZE_LIMITS.pen.min}"`);
    expect(canvasPrefsHtml).toContain(`max="${TOOL_SIZE_LIMITS.highlighter.max}"`);
    expect(canvasPrefsHtml).toContain(`max="${TOOL_SIZE_LIMITS.eraser.max}"`);
    expect(typeof SettingsModal).toBe('function');
    expect(useAiTraceStore.getState().isSettingsOpen).toBe(false);
  });
});
