import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Copy, Download, FileCode2, FileJson, Image as ImageIcon } from 'lucide-react';
import { ANALYSIS_MODE_META, resolveScanAnchors } from '../../core/ai/index.ts';
import { selectTraceForTier } from '../../core/evaluation/index.ts';
import {
  resolvePageDimensions,
  type PageReferenceImage,
  type PaperBackground,
  type Stroke,
} from '../../core/canvas/index.ts';
import {
  copyPngBlobToClipboard,
  exportPageToPngBlob,
  exportPageToSvgString,
  renderPageThumbnailDataUrl,
  sanitizeExportFileName,
  serializeWorkspaceBackup,
  triggerBlobDownload,
  type AiOverlayExportData,
  type ExportFormat,
} from '../../core/export/index.ts';
import { useAiTraceStore } from '../../store/useAiTraceStore.ts';
import { useCanvasStore } from '../../store/useCanvasStore.ts';
import type { ManagerStatusBanner } from './workspaceShared.ts';

export interface WorkspaceExportTabProps {
  readonly exportPageId: string;
  readonly allStrokesByPage: Record<string, Stroke[]>;
  readonly onChangeExportPageId: (pageId: string) => void;
  readonly onExportAllWorkspaceJson: () => Promise<void>;
  readonly onStatusBanner: (banner: ManagerStatusBanner | null) => void;
}

export function WorkspaceExportTab({
  exportPageId,
  allStrokesByPage,
  onChangeExportPageId,
  onExportAllWorkspaceJson,
  onStatusBanner,
}: WorkspaceExportTabProps) {
  const theme = useCanvasStore((s) => s.theme);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const pages = useCanvasStore((s) => s.pages);
  const folders = useCanvasStore((s) => s.folders);
  const loadPageStrokesSnapshot = useCanvasStore((s) => s.loadPageStrokesSnapshot);

  const sessionsByPage = useAiTraceStore((s) => s.sessionsByPage);
  const adaptiveByPage = useAiTraceStore((s) => s.adaptiveByPage);
  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);

  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');
  const [exportScale, setExportScale] = useState<1 | 2 | 3>(2);
  const [includeBackground, setIncludeBackground] = useState(true);
  const [includeAiOverlay, setIncludeAiOverlay] = useState(true);
  const [jsonExportScope, setJsonExportScope] = useState<'page' | 'workspace'>('page');
  const [customFileName, setCustomFileName] = useState<{
    readonly pageId: string;
    readonly value: string;
  } | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied' | 'unsupported'>('idle');

  const activePage = pages.find((p) => p.id === activePageId);
  const targetExportPage =
    pages.find((p) => p.id === exportPageId) ?? activePage ?? pages[0];
  const targetPageDims = resolvePageDimensions(targetExportPage);
  const targetExportStrokes = targetExportPage
    ? (allStrokesByPage[targetExportPage.id] ?? [])
    : [];
  const targetSession = targetExportPage ? sessionsByPage[targetExportPage.id] : undefined;

  const defaultExportFileName = targetExportPage
    ? sanitizeExportFileName(targetExportPage.title, 'tracemind-note')
    : 'tracemind-note';
  const exportFileName =
    customFileName && customFileName.pageId === targetExportPage?.id
      ? customFileName.value
      : defaultExportFileName;

  const targetAiOverlay: AiOverlayExportData | undefined = useMemo(() => {
    if (!includeAiOverlay || !targetSession) return undefined;
    const defaultColor = ANALYSIS_MODE_META[targetSession.result.mode].defaultStrokeColor;
    const resolvedAnchors = resolveScanAnchors(targetSession.result, defaultColor);
    const adaptiveForPage = adaptiveByPage[targetSession.pageId];
    const slice = adaptiveForPage
      ? selectTraceForTier(
          targetSession.result.tracePaths,
          targetSession.result.traceLabels,
          adaptiveForPage.unlockedTier,
          adaptiveForPage.guidanceMode,
          resolvedAnchors,
        )
      : {
          visibleAnchors: resolvedAnchors,
          visiblePaths: targetSession.result.tracePaths,
          visibleLabels: targetSession.result.traceLabels,
        };

    const adjustedAnchors = slice.visibleAnchors.map((anchor) => {
      const off = targetSession.anchorOffsets?.[anchor.id];
      return off
        ? { ...anchor, x: anchor.x + off.dx, y: anchor.y + off.dy }
        : anchor;
    });

    return {
      traceAnchors: adjustedAnchors,
      tracePaths: slice.visiblePaths,
      traceLabels: slice.visibleLabels,
      ...(targetSession.vectorLayerOffset
        ? { vectorOffset: targetSession.vectorLayerOffset }
        : {}),
      defaultColor,
      opacity: traceOpacity / 100,
    };
  }, [adaptiveByPage, includeAiOverlay, targetSession, traceOpacity]);

  const exportPreviewDataUrl = useMemo(() => {
    if (!targetExportPage) {
      return '';
    }
    return renderPageThumbnailDataUrl({
      sourceWidth: targetPageDims.pageWidth,
      sourceHeight: targetPageDims.pageHeight,
      strokes: targetExportStrokes,
      background: targetExportPage.background,
      theme,
      thumbWidth: 440,
      thumbHeight: 270,
    });
  }, [targetExportPage, targetExportStrokes, targetPageDims.pageHeight, targetPageDims.pageWidth, theme]);

  const handleDownloadExport = async () => {
    if (!targetExportPage) return;
    setIsExporting(true);
    onStatusBanner(null);

    try {
      const baseName = sanitizeExportFileName(exportFileName, defaultExportFileName);
      const latestStrokes = await loadPageStrokesSnapshot(targetExportPage.id);
      const dims = resolvePageDimensions(targetExportPage);

      if (exportFormat === 'png') {
        const blob = await exportPageToPngBlob({
          width: dims.pageWidth,
          height: dims.pageHeight,
          scale: exportScale,
          strokes: latestStrokes,
          ...(targetExportPage.referenceImages && targetExportPage.referenceImages.length > 0
            ? { referenceImages: targetExportPage.referenceImages }
            : {}),
          background: targetExportPage.background,
          theme,
          includeBackground,
          ...(targetAiOverlay ? { aiOverlay: targetAiOverlay } : {}),
        });
        triggerBlobDownload(blob, `${baseName}.png`);
        onStatusBanner({
          kind: 'success',
          text: `已导出高清 PNG 图片 (${baseName}.png · ${exportScale}x)`,
        });
      } else if (exportFormat === 'svg') {
        const svgString = exportPageToSvgString({
          width: dims.pageWidth,
          height: dims.pageHeight,
          strokes: latestStrokes,
          ...(targetExportPage.referenceImages && targetExportPage.referenceImages.length > 0
            ? { referenceImages: targetExportPage.referenceImages }
            : {}),
          background: targetExportPage.background,
          theme,
          includeBackground,
          title: targetExportPage.title,
          ...(targetAiOverlay ? { aiOverlay: targetAiOverlay } : {}),
        });
        triggerBlobDownload(
          new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }),
          `${baseName}.svg`,
        );
        onStatusBanner({
          kind: 'success',
          text: `已导出矢量 SVG 文件 (${baseName}.svg)`,
        });
      } else if (jsonExportScope === 'workspace') {
        await onExportAllWorkspaceJson();
      } else {
        const parentFolder = targetExportPage.folderId
          ? folders.find((f) => f.id === targetExportPage.folderId)
          : undefined;
        const json = serializeWorkspaceBackup(
          [{ page: targetExportPage, strokes: latestStrokes }],
          'page',
          parentFolder ? [parentFolder] : undefined,
        );
        triggerBlobDownload(
          new Blob([json], { type: 'application/json;charset=utf-8' }),
          `${baseName}.tracemind.json`,
        );
        onStatusBanner({
          kind: 'success',
          text: `已导出单页备份 (${baseName}.tracemind.json)`,
        });
      }
    } catch (error) {
      onStatusBanner({
        kind: 'error',
        text: error instanceof Error ? error.message : '导出失败，请重试',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyPng = async () => {
    if (!targetExportPage) return;
    setIsExporting(true);
    try {
      const latestStrokes = await loadPageStrokesSnapshot(targetExportPage.id);
      const dims = resolvePageDimensions(targetExportPage);
      const blob = await exportPageToPngBlob({
        width: dims.pageWidth,
        height: dims.pageHeight,
        scale: exportScale,
        strokes: latestStrokes,
        ...(targetExportPage.referenceImages && targetExportPage.referenceImages.length > 0
          ? { referenceImages: targetExportPage.referenceImages }
          : {}),
        background: targetExportPage.background,
        theme,
        includeBackground,
        ...(targetAiOverlay ? { aiOverlay: targetAiOverlay } : {}),
      });
      const ok = await copyPngBlobToClipboard(blob);
      setCopyFeedback(ok ? 'copied' : 'unsupported');
      window.setTimeout(() => setCopyFeedback('idle'), 2200);
    } catch {
      setCopyFeedback('unsupported');
      window.setTimeout(() => setCopyFeedback('idle'), 2200);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
      {/* Left: Preview */}
      <div className="flex flex-col gap-3">
        <div className="text-[11px] font-medium tracking-wider uppercase tm-subtle">
          导出预览
        </div>
        <div
          className="relative flex-1 min-h-60 rounded-2xl border tm-divider bg-[var(--tm-desk)] overflow-hidden flex items-center justify-center p-3"
          style={{
            backgroundImage: !includeBackground
              ? 'linear-gradient(45deg, rgba(161,161,170,0.16) 25%, transparent 25%), linear-gradient(-45deg, rgba(161,161,170,0.16) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(161,161,170,0.16) 75%), linear-gradient(-45deg, transparent 75%, rgba(161,161,170,0.16) 75%)'
              : undefined,
            backgroundSize: !includeBackground ? '16px 16px' : undefined,
            backgroundPosition: !includeBackground
              ? '0 0, 0 8px, 8px -8px, -8px 0px'
              : undefined,
          }}
        >
          {targetExportPage && (
            <ExportPreviewCanvas
              width={targetPageDims.pageWidth}
              height={targetPageDims.pageHeight}
              strokes={targetExportStrokes}
              referenceImages={targetExportPage.referenceImages}
              background={targetExportPage.background}
              theme={theme}
              includeBackground={includeBackground}
              aiOverlay={targetAiOverlay}
              fallbackUrl={exportPreviewDataUrl}
            />
          )}
        </div>

        {targetExportPage && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] tm-subtle tabular-nums">
            <span>
              {targetPageDims.pageWidth}×{targetPageDims.pageHeight}
              {exportFormat === 'png'
                ? ` · 输出 ${targetPageDims.pageWidth * exportScale}×${targetPageDims.pageHeight * exportScale}`
                : ''}
            </span>
            <span>
              {targetExportStrokes.length} 笔
              {targetAiOverlay
                ? ` · ${(targetAiOverlay.traceAnchors?.length ?? 0) + targetAiOverlay.traceLabels.length} 标注`
                : ''}
            </span>
          </div>
        )}
      </div>

      {/* Right: Export Options */}
      <div className="flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div>
            <label
              htmlFor="export-page-select"
              className="block text-xs font-medium tm-muted mb-1.5"
            >
              导出页面
            </label>
            <select
              id="export-page-select"
              data-testid="export-page-select"
              value={targetExportPage?.id ?? ''}
              onChange={(e) => onChangeExportPageId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
            >
              {pages.map((p, idx) => {
                const folder = p.folderId
                  ? folders.find((f) => f.id === p.folderId)
                  : undefined;
                return (
                  <option key={p.id} value={p.id}>
                    {idx + 1}. {folder ? `[${folder.name}] ` : ''}
                    {p.title} ({allStrokesByPage[p.id]?.length ?? 0} 笔)
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <span className="block text-xs font-medium tm-muted mb-1.5">
              导出格式
            </span>
            <div className="grid grid-cols-3 gap-2">
              <FormatCard
                testId="export-format-png"
                selected={exportFormat === 'png'}
                onClick={() => setExportFormat('png')}
                icon={<ImageIcon className="w-4 h-4" />}
                title="PNG 图片"
              />
              <FormatCard
                testId="export-format-svg"
                selected={exportFormat === 'svg'}
                onClick={() => setExportFormat('svg')}
                icon={<FileCode2 className="w-4 h-4" />}
                title="SVG 矢量"
              />
              <FormatCard
                testId="export-format-json"
                selected={exportFormat === 'json'}
                onClick={() => setExportFormat('json')}
                icon={<FileJson className="w-4 h-4" />}
                title="JSON 备份"
              />
            </div>
          </div>

          {exportFormat === 'png' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs tm-muted">分辨率倍率</span>
              <div className="flex items-center gap-1 p-0.5 rounded-full bg-[var(--tm-surface-subtle)]">
                {([1, 2, 3] as const).map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    data-testid={`export-scale-${scale}x`}
                    onClick={() => setExportScale(scale)}
                    className={`px-3 py-1 rounded-full text-xs font-mono font-medium transition-colors ${
                      exportScale === scale
                        ? 'tm-pill-active'
                        : 'tm-muted hover:text-[var(--tm-ink)]'
                    }`}
                  >
                    {scale}x
                  </button>
                ))}
              </div>
            </div>
          )}

          {exportFormat === 'json' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs tm-muted">备份范围</span>
              <div className="flex items-center gap-1 p-0.5 rounded-full bg-[var(--tm-surface-subtle)]">
                <button
                  type="button"
                  onClick={() => setJsonExportScope('page')}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                    jsonExportScope === 'page'
                      ? 'tm-pill-active'
                      : 'tm-muted hover:text-[var(--tm-ink)]'
                  }`}
                >
                  仅当前页
                </button>
                <button
                  type="button"
                  onClick={() => setJsonExportScope('workspace')}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                    jsonExportScope === 'workspace'
                      ? 'tm-pill-active'
                      : 'tm-muted hover:text-[var(--tm-ink)]'
                  }`}
                >
                  全部 ({pages.length} 页)
                </button>
              </div>
            </div>
          )}

          {exportFormat !== 'json' && (
            <div className="space-y-2.5 pt-2 border-t tm-divider">
              <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
                <span className="tm-muted">包含纸张背景（关闭则透明）</span>
                <input
                  type="checkbox"
                  data-testid="export-include-bg"
                  checked={includeBackground}
                  onChange={(e) => setIncludeBackground(e.target.checked)}
                  className="w-4 h-4 rounded accent-[var(--tm-accent)]"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
                <span className={targetSession ? 'tm-muted' : 'tm-subtle'}>
                  包含 AI 引导与标注重叠层
                </span>
                <input
                  type="checkbox"
                  data-testid="export-include-ai"
                  disabled={!targetSession}
                  checked={Boolean(targetSession && includeAiOverlay)}
                  onChange={(e) => setIncludeAiOverlay(e.target.checked)}
                  className="w-4 h-4 rounded accent-[var(--tm-accent)] disabled:opacity-40"
                />
              </label>
            </div>
          )}

          {!(exportFormat === 'json' && jsonExportScope === 'workspace') && (
            <div>
              <label
                htmlFor="export-filename-input"
                className="block text-xs font-medium tm-muted mb-1.5"
              >
                文件名
              </label>
              <div className="flex items-center rounded-xl border tm-divider bg-[var(--tm-surface-subtle)] overflow-hidden">
                <input
                  id="export-filename-input"
                  data-testid="export-filename-input"
                  type="text"
                  value={exportFileName}
                  onChange={(e) =>
                    targetExportPage &&
                    setCustomFileName({
                      pageId: targetExportPage.id,
                      value: e.target.value,
                    })
                  }
                  className="flex-1 px-3 py-2 bg-transparent text-xs outline-none"
                />
                <span className="px-3 text-[11px] font-mono tm-subtle border-l tm-divider">
                  {exportFormat === 'json' ? '.tracemind.json' : `.${exportFormat}`}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-3 border-t tm-divider">
          <button
            type="button"
            data-testid="export-download-button"
            disabled={isExporting || !targetExportPage}
            onClick={() => void handleDownloadExport()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full tm-pill-active hover:opacity-90 disabled:opacity-50 text-xs font-medium transition-opacity"
          >
            <Download className="w-4 h-4" />
            <span>
              {isExporting
                ? '正在生成…'
                : exportFormat === 'png'
                  ? '下载 PNG'
                  : exportFormat === 'svg'
                    ? '下载 SVG'
                    : '下载 JSON 备份'}
            </span>
          </button>

          {exportFormat === 'png' && (
            <button
              type="button"
              data-testid="export-copy-png-button"
              disabled={isExporting || !targetExportPage}
              onClick={() => void handleCopyPng()}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-full bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-xs font-medium transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>
                {copyFeedback === 'copied'
                  ? '已复制'
                  : copyFeedback === 'unsupported'
                    ? '不支持复制'
                    : '复制图片'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function FormatCard({
  testId,
  selected,
  onClick,
  icon,
  title,
}: {
  readonly testId: string;
  readonly selected: boolean;
  readonly onClick: () => void;
  readonly icon: ReactNode;
  readonly title: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`p-3 rounded-xl text-left transition-colors ${
        selected
          ? 'tm-pill-active'
          : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
      }`}
    >
      <div className="mb-1.5">{icon}</div>
      <div className="text-xs font-medium">{title}</div>
    </button>
  );
}

function ExportPreviewCanvas({
  width,
  height,
  strokes,
  referenceImages,
  background,
  theme,
  includeBackground,
  aiOverlay,
  fallbackUrl,
}: {
  readonly width: number;
  readonly height: number;
  readonly strokes: readonly Stroke[];
  readonly referenceImages?: readonly PageReferenceImage[] | undefined;
  readonly background: PaperBackground;
  readonly theme: 'light' | 'dark';
  readonly includeBackground: boolean;
  readonly aiOverlay?: AiOverlayExportData | undefined;
  readonly fallbackUrl: string;
}) {
  const [previewSrc, setPreviewSrc] = useState(fallbackUrl);
  const activeBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void exportPageToPngBlob({
      width,
      height,
      scale: 1,
      strokes,
      ...(referenceImages && referenceImages.length > 0 ? { referenceImages } : {}),
      background,
      theme,
      includeBackground,
      ...(aiOverlay ? { aiOverlay } : {}),
    })
      .then((blob) => {
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        if (activeBlobUrlRef.current) {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        }
        activeBlobUrlRef.current = url;
        setPreviewSrc(url);
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewSrc(fallbackUrl);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [aiOverlay, background, fallbackUrl, height, includeBackground, referenceImages, strokes, theme, width]);

  useEffect(() => {
    return () => {
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
    };
  }, []);

  if (!previewSrc) {
    return <span className="text-xs text-zinc-400">生成预览中...</span>;
  }

  return (
    <img
      src={previewSrc}
      alt="导出预览图"
      className="max-w-full max-h-60 object-contain rounded-lg shadow-sm"
    />
  );
}
