import { clampTraceLabelCoordinates } from '../ai/commitToCanvas.ts';
import type { TraceLabelItem, TracePathStep } from '../ai/types.ts';
import { computeStrokeBoundingBox } from '../canvas/eraser.ts';
import {
  computeStrokeOutline,
  drawPaperBackground,
  drawStrokeToContext,
  getSvgPathFromOutline,
  resolveStrokeDisplayColor,
} from '../canvas/strokeRenderer.ts';
import {
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
  type FolderDocument,
  type PageDocument,
  type PaperBackground,
  type Stroke,
  type StrokePoint,
  type StrokeTool,
  type ThemeMode,
} from '../canvas/types.ts';

export type ExportFormat = 'png' | 'svg' | 'json';

export interface AiOverlayExportData {
  readonly tracePaths: readonly TracePathStep[];
  readonly traceLabels: readonly TraceLabelItem[];
  readonly defaultColor: string;
  readonly opacity?: number;
}

export interface RenderExportCanvasOptions {
  readonly width: number;
  readonly height: number;
  readonly scale?: number;
  readonly strokes: readonly Stroke[];
  readonly background: PaperBackground;
  readonly theme: ThemeMode;
  readonly includeBackground: boolean;
  readonly aiOverlay?: AiOverlayExportData;
}

export interface ExportSvgOptions {
  readonly width: number;
  readonly height: number;
  readonly strokes: readonly Stroke[];
  readonly background: PaperBackground;
  readonly theme: ThemeMode;
  readonly includeBackground: boolean;
  readonly title?: string;
  readonly aiOverlay?: AiOverlayExportData;
}

export interface WorkspaceBackupPageEntry {
  readonly page: PageDocument;
  readonly strokes: readonly Stroke[];
}

export interface WorkspaceBackupDocument {
  readonly format: 'tracemind-backup';
  readonly schemaVersion: 1;
  readonly exportedAt: string;
  readonly scope: 'workspace' | 'page';
  readonly folders?: readonly FolderDocument[];
  readonly pages: readonly WorkspaceBackupPageEntry[];
}

export interface ParsedWorkspaceBackupBundle {
  readonly folders: FolderDocument[];
  readonly pages: WorkspaceBackupPageEntry[];
}

const VALID_BACKGROUNDS = new Set<PaperBackground>(['blank', 'dots', 'grid', 'ruled']);

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeExportFileName(raw: string, fallback = 'tracemind-note'): string {
  const cleaned = raw
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || fallback;
}

function drawAiOverlayToContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: ThemeMode,
  overlay: AiOverlayExportData,
): void {
  const opacity = Math.max(0, Math.min(1, overlay.opacity ?? 0.92));
  const haloColor = theme === 'dark' ? '#0f1117' : '#fafaf9';

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.75;

  for (const step of overlay.tracePaths) {
    const color = resolveStrokeDisplayColor(step.color ?? overlay.defaultColor, theme);
    ctx.strokeStyle = color;
    try {
      const path = new Path2D(step.d);
      ctx.stroke(path);
    } catch {
      // Ignore malformed SVG paths during canvas export
    }
  }

  for (const label of overlay.traceLabels) {
    const clamped = clampTraceLabelCoordinates(label.x, label.y, width, height);
    ctx.font = `600 ${label.fontSize}px "Segoe Print", "KaiTi", "STKaiti", "PingFang SC", cursive, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, Math.round(label.fontSize * 0.22));
    ctx.strokeStyle = haloColor;
    ctx.strokeText(label.text, clamped.x, clamped.y);
    ctx.fillStyle = resolveStrokeDisplayColor(label.color, theme);
    ctx.fillText(label.text, clamped.x, clamped.y);
  }

  ctx.restore();
}

export function renderPageToCanvas(options: RenderExportCanvasOptions): HTMLCanvasElement {
  const safeWidth = Math.max(1, Math.round(options.width));
  const safeHeight = Math.max(1, Math.round(options.height));
  const scale = Math.max(1, Math.min(3, options.scale ?? 2));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(safeWidth * scale);
  canvas.height = Math.round(safeHeight * scale);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法创建导出渲染上下文');
  }

  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  if (options.includeBackground) {
    drawPaperBackground(ctx, safeWidth, safeHeight, options.background, options.theme);
  } else {
    ctx.clearRect(0, 0, safeWidth, safeHeight);
  }

  for (const stroke of options.strokes) {
    drawStrokeToContext(ctx, stroke, options.theme);
  }

  if (options.aiOverlay) {
    drawAiOverlayToContext(ctx, safeWidth, safeHeight, options.theme, options.aiOverlay);
  }

  return canvas;
}

export async function exportPageToPngBlob(
  options: RenderExportCanvasOptions,
): Promise<Blob> {
  const canvas = renderPageToCanvas(options);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('导出 PNG 图片失败'));
          return;
        }
        resolve(blob);
      },
      'image/png',
      1,
    );
  });
}

export function renderPageThumbnailDataUrl(options: {
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly strokes: readonly Stroke[];
  readonly background: PaperBackground;
  readonly theme: ThemeMode;
  readonly thumbWidth?: number;
  readonly thumbHeight?: number;
}): string {
  const thumbW = Math.max(80, options.thumbWidth ?? 280);
  const thumbH = Math.max(50, options.thumbHeight ?? 168);
  const srcW = Math.max(320, options.sourceWidth);
  const srcH = Math.max(240, options.sourceHeight);

  const canvas = document.createElement('canvas');
  canvas.width = thumbW * 2;
  canvas.height = thumbH * 2;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return '';
  }

  ctx.setTransform(2, 0, 0, 2, 0, 0);
  drawPaperBackground(ctx, thumbW, thumbH, options.background, options.theme);

  // Fit either the full viewport or overflowing strokes gracefully into thumbnail box
  let contentMaxX = srcW;
  let contentMaxY = srcH;
  for (const stroke of options.strokes) {
    if (stroke.bbox.maxX > contentMaxX) contentMaxX = stroke.bbox.maxX + 24;
    if (stroke.bbox.maxY > contentMaxY) contentMaxY = stroke.bbox.maxY + 24;
  }

  const fitScale = Math.min(thumbW / contentMaxX, thumbH / contentMaxY);
  const offsetX = (thumbW - contentMaxX * fitScale) / 2;
  const offsetY = (thumbH - contentMaxY * fitScale) / 2;

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(fitScale, fitScale);
  for (const stroke of options.strokes) {
    drawStrokeToContext(ctx, stroke, options.theme);
  }
  ctx.restore();

  return canvas.toDataURL('image/png');
}

function buildSvgBackgroundFragment(
  width: number,
  height: number,
  background: PaperBackground,
  theme: ThemeMode,
): { readonly defs: string; readonly elements: string } {
  const fill = theme === 'dark' ? '#0f1117' : '#fafaf9';
  const dotColor = theme === 'dark' ? '#2b3140' : '#cbd5e1';
  const gridMinor = theme === 'dark' ? '#191d27' : '#ececef';
  const ruled = theme === 'dark' ? '#202634' : '#e4e4e7';

  if (background === 'blank') {
    return {
      defs: '',
      elements: `<rect x="0" y="0" width="${width}" height="${height}" fill="${fill}" />`,
    };
  }

  if (background === 'dots') {
    return {
      defs: `<pattern id="tm-dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="24" cy="24" r="1.15" fill="${dotColor}" /></pattern>`,
      elements: `<rect x="0" y="0" width="${width}" height="${height}" fill="${fill}" /><rect x="0" y="0" width="${width}" height="${height}" fill="url(#tm-dots)" />`,
    };
  }

  if (background === 'grid') {
    return {
      defs: `<pattern id="tm-grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M 28 0 L 0 0 0 28" fill="none" stroke="${gridMinor}" stroke-width="1" /></pattern>`,
      elements: `<rect x="0" y="0" width="${width}" height="${height}" fill="${fill}" /><rect x="0" y="0" width="${width}" height="${height}" fill="url(#tm-grid)" />`,
    };
  }

  return {
    defs: `<pattern id="tm-ruled" width="34" height="34" patternUnits="userSpaceOnUse"><line x1="0" y1="34" x2="34" y2="34" stroke="${ruled}" stroke-width="1" /></pattern>`,
    elements: `<rect x="0" y="0" width="${width}" height="${height}" fill="${fill}" /><rect x="0" y="0" width="${width}" height="${height}" fill="url(#tm-ruled)" />`,
  };
}

export function exportPageToSvgString(options: ExportSvgOptions): string {
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const haloColor = options.theme === 'dark' ? '#0f1117' : '#fafaf9';

  const bgFragment = options.includeBackground
    ? buildSvgBackgroundFragment(width, height, options.background, options.theme)
    : { defs: '', elements: '' };

  const strokeFragments: string[] = [];
  for (const stroke of options.strokes) {
    if (stroke.textAnnotation) {
      const ann = stroke.textAnnotation;
      const color = resolveStrokeDisplayColor(ann.color, options.theme);
      const haloWidth = Math.max(3, Math.round(ann.fontSize * 0.2));
      strokeFragments.push(
        `<text x="${ann.x.toFixed(1)}" y="${ann.y.toFixed(1)}" fill="${escapeXml(color)}" stroke="${haloColor}" stroke-width="${haloWidth}" stroke-linejoin="round" font-size="${ann.fontSize}" font-weight="600" text-anchor="middle" dominant-baseline="central" style="paint-order:stroke;font-family:'Segoe Print','KaiTi','STKaiti','PingFang SC',cursive,sans-serif">${escapeXml(ann.text)}</text>`,
      );
      continue;
    }

    if (stroke.points.length === 0) continue;
    const outline = computeStrokeOutline(stroke.points, stroke.style, true);
    const d = getSvgPathFromOutline(outline);
    if (!d) continue;

    const color = resolveStrokeDisplayColor(stroke.style.color, options.theme);
    const opacity =
      stroke.style.tool === 'highlighter' && options.theme === 'dark'
        ? Math.min(stroke.style.opacity, 0.28)
        : stroke.style.opacity;

    strokeFragments.push(
      `<path d="${escapeXml(d)}" fill="${escapeXml(color)}" fill-opacity="${opacity.toFixed(2)}" />`,
    );
  }

  const aiFragments: string[] = [];
  if (options.aiOverlay) {
    const overlayOpacity = Math.max(0, Math.min(1, options.aiOverlay.opacity ?? 0.92));
    const inner: string[] = [];

    for (const step of options.aiOverlay.tracePaths) {
      const color = resolveStrokeDisplayColor(
        step.color ?? options.aiOverlay.defaultColor,
        options.theme,
      );
      inner.push(
        `<path d="${escapeXml(step.d)}" fill="none" stroke="${escapeXml(color)}" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />`,
      );
    }

    for (const label of options.aiOverlay.traceLabels) {
      const clamped = clampTraceLabelCoordinates(label.x, label.y, width, height);
      const color = resolveStrokeDisplayColor(label.color, options.theme);
      const haloWidth = Math.max(3, Math.round(label.fontSize * 0.22));
      inner.push(
        `<text x="${clamped.x.toFixed(1)}" y="${clamped.y.toFixed(1)}" fill="${escapeXml(color)}" stroke="${haloColor}" stroke-width="${haloWidth}" stroke-linejoin="round" font-size="${label.fontSize}" font-weight="600" text-anchor="middle" dominant-baseline="central" style="paint-order:stroke;font-family:'Segoe Print','KaiTi','STKaiti','PingFang SC',cursive,sans-serif">${escapeXml(label.text)}</text>`,
      );
    }

    if (inner.length > 0) {
      aiFragments.push(
        `<g opacity="${overlayOpacity.toFixed(2)}">${inner.join('')}</g>`,
      );
    }
  }

  const titleEl = options.title ? `<title>${escapeXml(options.title)}</title>` : '';
  const defsEl = bgFragment.defs ? `<defs>${bgFragment.defs}</defs>` : '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    titleEl,
    defsEl,
    bgFragment.elements,
    `<g id="tracemind-strokes">${strokeFragments.join('')}</g>`,
    aiFragments.join(''),
    `</svg>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function serializeWorkspaceBackup(
  entries: readonly WorkspaceBackupPageEntry[],
  scope: 'workspace' | 'page',
  folders?: readonly FolderDocument[],
): string {
  const payload: WorkspaceBackupDocument = {
    format: 'tracemind-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope,
    ...(folders && folders.length > 0 ? { folders } : {}),
    pages: entries,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseWorkspaceBackupBundle(
  rawJson: string,
  startingOrder = 0,
  startingFolderOrder = 0,
): ParsedWorkspaceBackupBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('备份文件不是合法的 JSON 格式');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件根节点无效');
  }

  const doc = parsed as Record<string, unknown>;
  if (doc.format !== 'tracemind-backup' || !Array.isArray(doc.pages)) {
    throw new Error('不支持的备份文件格式，请选择 TraceMind 导出的 .tracemind.json 文件');
  }

  const now = Date.now();
  const folderIdMap = new Map<string, string>();
  const folders: FolderDocument[] = [];
  const rawFolders = Array.isArray(doc.folders) ? doc.folders : [];

  rawFolders.forEach((rawFolder, idx) => {
    if (!rawFolder || typeof rawFolder !== 'object') return;
    const fObj = rawFolder as Record<string, unknown>;
    const oldId = typeof fObj.id === 'string' ? fObj.id.trim() : '';
    const name =
      typeof fObj.name === 'string' && fObj.name.trim().length > 0
        ? fObj.name.trim()
        : `导入文件夹 ${idx + 1}`;
    const newId = crypto.randomUUID();
    if (oldId) {
      folderIdMap.set(oldId, newId);
    }
    folders.push({
      id: newId,
      name,
      order: startingFolderOrder + folders.length,
      isExpanded: typeof fObj.isExpanded === 'boolean' ? fObj.isExpanded : true,
      createdAt:
        typeof fObj.createdAt === 'number' && Number.isFinite(fObj.createdAt)
          ? fObj.createdAt
          : now,
      updatedAt: now,
    });
  });

  const results: WorkspaceBackupPageEntry[] = [];

  doc.pages.forEach((rawEntry, pageIdx) => {
    if (!rawEntry || typeof rawEntry !== 'object') return;
    const entryObj = rawEntry as Record<string, unknown>;
    const rawPage = entryObj.page as Record<string, unknown> | undefined;
    if (!rawPage || typeof rawPage !== 'object') return;

    const newPageId = crypto.randomUUID();
    const rawBg = rawPage.background as PaperBackground;
    const background: PaperBackground = VALID_BACKGROUNDS.has(rawBg) ? rawBg : 'dots';
    const rawTitle =
      typeof rawPage.title === 'string' && rawPage.title.trim().length > 0
        ? rawPage.title.trim()
        : `导入页面 ${pageIdx + 1}`;
    const rawFolderId =
      typeof rawPage.folderId === 'string' ? rawPage.folderId.trim() : '';
    const mappedFolderId = rawFolderId ? (folderIdMap.get(rawFolderId) ?? null) : null;

    const page: PageDocument = {
      id: newPageId,
      title: rawTitle,
      order: startingOrder + results.length,
      background,
      folderId: mappedFolderId,
      createdAt:
        typeof rawPage.createdAt === 'number' && Number.isFinite(rawPage.createdAt)
          ? rawPage.createdAt
          : now,
      updatedAt: now,
    };

    const rawStrokes = Array.isArray(entryObj.strokes) ? entryObj.strokes : [];
    const strokes: Stroke[] = [];

    for (const rawStroke of rawStrokes) {
      if (!rawStroke || typeof rawStroke !== 'object') continue;
      const st = rawStroke as Record<string, unknown>;
      const rawPoints = Array.isArray(st.points) ? st.points : [];
      const points: StrokePoint[] = [];

      for (const rawPt of rawPoints) {
        if (!rawPt || typeof rawPt !== 'object') continue;
        const pt = rawPt as Record<string, unknown>;
        if (
          typeof pt.x === 'number' &&
          Number.isFinite(pt.x) &&
          typeof pt.y === 'number' &&
          Number.isFinite(pt.y)
        ) {
          points.push({
            x: pt.x,
            y: pt.y,
            pressure:
              typeof pt.pressure === 'number' && Number.isFinite(pt.pressure)
                ? pt.pressure
                : 0.5,
            t: typeof pt.t === 'number' && Number.isFinite(pt.t) ? pt.t : 0,
          });
        }
      }

      if (points.length === 0) continue;

      const rawStyle = (st.style ?? {}) as Record<string, unknown>;
      const tool: StrokeTool =
        rawStyle.tool === 'highlighter' ? 'highlighter' : 'pen';
      const color =
        typeof rawStyle.color === 'string' && rawStyle.color.trim()
          ? rawStyle.color.trim()
          : '#18181b';
      const size =
        typeof rawStyle.size === 'number' && Number.isFinite(rawStyle.size)
          ? Math.max(1, Math.min(72, rawStyle.size))
          : 4;
      const opacity =
        typeof rawStyle.opacity === 'number' && Number.isFinite(rawStyle.opacity)
          ? Math.max(0.05, Math.min(1, rawStyle.opacity))
          : PEN_HIGHLIGHTER_DEFAULT_OPACITY[tool];

      const rawAnn = st.textAnnotation as Record<string, unknown> | undefined;
      const hasValidText =
        rawAnn &&
        typeof rawAnn === 'object' &&
        typeof rawAnn.text === 'string' &&
        rawAnn.text.trim().length > 0 &&
        typeof rawAnn.x === 'number' &&
        Number.isFinite(rawAnn.x) &&
        typeof rawAnn.y === 'number' &&
        Number.isFinite(rawAnn.y);

      const rawBbox = st.bbox as Record<string, unknown> | undefined;
      const hasValidBbox =
        rawBbox &&
        typeof rawBbox.minX === 'number' &&
        typeof rawBbox.minY === 'number' &&
        typeof rawBbox.maxX === 'number' &&
        typeof rawBbox.maxY === 'number';

      strokes.push({
        id: crypto.randomUUID(),
        pageId: newPageId,
        points,
        style: { tool, color, size, opacity },
        bbox: hasValidBbox
          ? {
              minX: Number(rawBbox.minX),
              minY: Number(rawBbox.minY),
              maxX: Number(rawBbox.maxX),
              maxY: Number(rawBbox.maxY),
            }
          : computeStrokeBoundingBox(points, size),
        createdAt:
          typeof st.createdAt === 'number' && Number.isFinite(st.createdAt)
            ? st.createdAt
            : now + strokes.length,
        ...(hasValidText
          ? {
              textAnnotation: {
                text: String(rawAnn.text),
                x: Number(rawAnn.x),
                y: Number(rawAnn.y),
                fontSize:
                  typeof rawAnn.fontSize === 'number' && Number.isFinite(rawAnn.fontSize)
                    ? Math.max(8, Math.min(96, rawAnn.fontSize))
                    : 18,
                color:
                  typeof rawAnn.color === 'string' && rawAnn.color.trim()
                    ? rawAnn.color.trim()
                    : color,
              },
            }
          : {}),
      });
    }

    results.push({ page, strokes });
  });

  if (results.length === 0) {
    throw new Error('备份文件中未包含有效的画板页面数据');
  }

  return { folders, pages: results };
}

export function parseWorkspaceBackup(
  rawJson: string,
  startingOrder = 0,
): WorkspaceBackupPageEntry[] {
  return parseWorkspaceBackupBundle(rawJson, startingOrder).pages;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}
