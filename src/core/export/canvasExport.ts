import {
  buildAiOverlaySvgFragment,
  drawAiOverlayToContext,
  type AiOverlayExportData,
} from './aiOverlayExport.ts';
import { computeStrokeBoundingBox } from '../canvas/eraser.ts';
import { computeObjectBoundingBox } from '../canvas/objects.ts';
import {
  computeStrokeOutline,
  drawPaperBackground,
  drawStrokeToContext,
  getSvgPathFromOutline,
  resolveStrokeDisplayColor,
} from '../canvas/strokeRenderer.ts';
import {
  drawDecodedImagesToContext,
  getCachedDecodedImage,
  loadDecodedImagesForPage,
  type DecodedDrawableImage,
} from '../canvas/imageUtils.ts';
import {
  PEN_HIGHLIGHTER_DEFAULT_OPACITY,
  type CanvasShapeData,
  type FolderDocument,
  type PageDocument,
  type PageReferenceImage,
  type PaperBackground,
  type ShapeKind,
  type Stroke,
  type StrokePoint,
  type StrokeTool,
  type ThemeMode,
} from '../canvas/types.ts';

export type { AiOverlayExportData };

export type ExportFormat = 'png' | 'svg' | 'json';

export interface RenderExportCanvasOptions {
  readonly width: number;
  readonly height: number;
  readonly scale?: number;
  readonly strokes: readonly Stroke[];
  readonly referenceImages?: readonly PageReferenceImage[];
  readonly decodedImages?: readonly DecodedDrawableImage[];
  readonly background: PaperBackground;
  readonly theme: ThemeMode;
  readonly includeBackground: boolean;
  readonly aiOverlay?: AiOverlayExportData;
}

export interface ExportSvgOptions {
  readonly width: number;
  readonly height: number;
  readonly strokes: readonly Stroke[];
  readonly referenceImages?: readonly PageReferenceImage[];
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

  if (options.decodedImages && options.decodedImages.length > 0) {
    drawDecodedImagesToContext(ctx, options.decodedImages);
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
  const decodedImages =
    options.decodedImages ??
    (options.referenceImages && options.referenceImages.length > 0
      ? await loadDecodedImagesForPage(options.referenceImages)
      : []);
  const canvas = renderPageToCanvas({
    ...options,
    decodedImages,
  });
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
  readonly referenceImages?: readonly PageReferenceImage[];
  readonly decodedImages?: readonly DecodedDrawableImage[];
  readonly background: PaperBackground;
  readonly theme: ThemeMode;
  readonly thumbWidth?: number;
  readonly thumbHeight?: number;
}): string {
  if (typeof document === 'undefined') {
    return '';
  }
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

  // Fit either the full viewport or overflowing strokes / images gracefully into thumbnail box
  let contentMaxX = srcW;
  let contentMaxY = srcH;
  for (const stroke of options.strokes) {
    if (stroke.bbox.maxX > contentMaxX) contentMaxX = stroke.bbox.maxX + 24;
    if (stroke.bbox.maxY > contentMaxY) contentMaxY = stroke.bbox.maxY + 24;
  }
  for (const img of options.referenceImages ?? []) {
    if (img.x + img.width > contentMaxX) contentMaxX = img.x + img.width + 24;
    if (img.y + img.height > contentMaxY) contentMaxY = img.y + img.height + 24;
  }

  const fitScale = Math.min(thumbW / contentMaxX, thumbH / contentMaxY);
  const offsetX = (thumbW - contentMaxX * fitScale) / 2;
  const offsetY = (thumbH - contentMaxY * fitScale) / 2;

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(fitScale, fitScale);

  if (options.decodedImages && options.decodedImages.length > 0) {
    drawDecodedImagesToContext(ctx, options.decodedImages);
  } else if (options.referenceImages && options.referenceImages.length > 0) {
    for (const img of options.referenceImages) {
      const cached = getCachedDecodedImage(img.dataUrl);
      if (cached) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.05, Math.min(1, img.opacity));
        ctx.drawImage(cached, img.x, img.y, img.width, img.height);
        ctx.restore();
      } else {
        // Lightweight wireframe fallback while image decodes or in headless renderers
        ctx.save();
        ctx.globalAlpha = Math.max(0.15, Math.min(0.8, img.opacity));
        ctx.fillStyle =
          options.theme === 'dark' ? 'rgba(244, 244, 245, 0.08)' : 'rgba(24, 24, 27, 0.06)';
        ctx.strokeStyle =
          options.theme === 'dark' ? 'rgba(244, 244, 245, 0.28)' : 'rgba(24, 24, 27, 0.24)';
        ctx.lineWidth = Math.max(2, 1.5 / Math.max(0.1, fitScale));
        ctx.fillRect(img.x, img.y, img.width, img.height);
        ctx.strokeRect(img.x, img.y, img.width, img.height);
        ctx.restore();
      }
    }
  }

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
  const fill = theme === 'dark' ? '#1e2126' : '#f9f5ec';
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
  const haloColor = options.theme === 'dark' ? '#1e2126' : '#f9f5ec';

  const bgFragment = options.includeBackground
    ? buildSvgBackgroundFragment(width, height, options.background, options.theme)
    : { defs: '', elements: '' };

  const strokeFragments: string[] = [];
  for (const stroke of options.strokes) {
    if (stroke.textAnnotation) {
      const ann = stroke.textAnnotation;
      const align = ann.align ?? 'center';
      const anchor = align === 'left' ? 'start' : 'middle';
      const baseline = align === 'left' ? 'text-before-edge' : 'central';
      const color = resolveStrokeDisplayColor(ann.color, options.theme);
      const haloWidth = Math.max(3, Math.round(ann.fontSize * 0.2));
      const lines = ann.text.split(/\r?\n/);
      const lineHeight = Math.max(14, ann.fontSize * 1.32);
      const fontFamily =
        align === 'left'
          ? "'Inter','PingFang SC','Microsoft YaHei',sans-serif"
          : "'Segoe Print','KaiTi','STKaiti','PingFang SC',cursive,sans-serif";
      const startOffset = align === 'left' ? 0 : -((lines.length - 1) * lineHeight) / 2;

      if (lines.length === 1) {
        strokeFragments.push(
          `<text x="${ann.x.toFixed(1)}" y="${ann.y.toFixed(1)}" fill="${escapeXml(color)}" stroke="${align === 'center' ? haloColor : 'none'}" stroke-width="${align === 'center' ? haloWidth : 0}" stroke-linejoin="round" font-size="${ann.fontSize}" font-weight="${align === 'left' ? '500' : '600'}" text-anchor="${anchor}" dominant-baseline="${baseline}" style="paint-order:stroke;font-family:${fontFamily}">${escapeXml(ann.text)}</text>`,
        );
      } else {
        const tspans = lines
          .map((line, i) => {
            const dy = i === 0 ? startOffset : lineHeight;
            return `<tspan x="${ann.x.toFixed(1)}" dy="${dy.toFixed(1)}">${escapeXml(line || ' ')}</tspan>`;
          })
          .join('');
        strokeFragments.push(
          `<text x="${ann.x.toFixed(1)}" y="${ann.y.toFixed(1)}" fill="${escapeXml(color)}" font-size="${ann.fontSize}" font-weight="${align === 'left' ? '500' : '600'}" text-anchor="${anchor}" dominant-baseline="${baseline}" style="font-family:${fontFamily}">${tspans}</text>`,
        );
      }
      continue;
    }

    if (stroke.shape) {
      const sh = stroke.shape;
      const color = resolveStrokeDisplayColor(stroke.style.color, options.theme);
      const sw = Math.max(1, stroke.style.size).toFixed(1);
      const opacity = stroke.style.opacity.toFixed(2);
      const fillAttr = sh.filled ? `fill="${escapeXml(color)}" fill-opacity="0.12"` : 'fill="none"';

      if (sh.kind === 'rect') {
        const rx = Math.min(sh.x, sh.x + sh.width);
        const ry = Math.min(sh.y, sh.y + sh.height);
        const rw = Math.abs(sh.width);
        const rh = Math.abs(sh.height);
        const cr = Math.min(4, rw * 0.15, rh * 0.15).toFixed(1);
        strokeFragments.push(
          `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="${cr}" ${fillAttr} stroke="${escapeXml(color)}" stroke-width="${sw}" stroke-opacity="${opacity}" stroke-linejoin="round" />`,
        );
      } else if (sh.kind === 'ellipse') {
        const cx = sh.x + sh.width / 2;
        const cy = sh.y + sh.height / 2;
        const rx = Math.max(1, Math.abs(sh.width) / 2);
        const ry = Math.max(1, Math.abs(sh.height) / 2);
        strokeFragments.push(
          `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" ${fillAttr} stroke="${escapeXml(color)}" stroke-width="${sw}" stroke-opacity="${opacity}" />`,
        );
      } else {
        const x1 = sh.x;
        const y1 = sh.y;
        const x2 = sh.x + sh.width;
        const y2 = sh.y + sh.height;
        strokeFragments.push(
          `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${escapeXml(color)}" stroke-width="${sw}" stroke-opacity="${opacity}" stroke-linecap="round" />`,
        );
        if (sh.kind === 'arrow' && Math.hypot(sh.width, sh.height) >= 6) {
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const headLen = Math.max(10, Math.min(28, stroke.style.size * 3.2));
          const wingAngle = (27 * Math.PI) / 180;
          const lx = x2 - headLen * Math.cos(angle - wingAngle);
          const ly = y2 - headLen * Math.sin(angle - wingAngle);
          const rx = x2 - headLen * Math.cos(angle + wingAngle);
          const ry = y2 - headLen * Math.sin(angle + wingAngle);
          strokeFragments.push(
            `<path d="M ${lx.toFixed(1)} ${ly.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${rx.toFixed(1)} ${ry.toFixed(1)}" fill="none" stroke="${escapeXml(color)}" stroke-width="${sw}" stroke-opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round" />`,
          );
        }
      }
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

  const imageFragments: string[] = [];
  if (options.referenceImages && options.referenceImages.length > 0) {
    for (const img of options.referenceImages) {
      imageFragments.push(
        `<image href="${escapeXml(img.dataUrl)}" x="${img.x.toFixed(1)}" y="${img.y.toFixed(1)}" width="${img.width.toFixed(1)}" height="${img.height.toFixed(1)}" opacity="${Math.max(0.05, Math.min(1, img.opacity)).toFixed(2)}" preserveAspectRatio="none" />`,
      );
    }
  }

  const aiOverlaySvg = options.aiOverlay
    ? buildAiOverlaySvgFragment(width, height, options.theme, haloColor, options.aiOverlay)
    : '';

  const titleEl = options.title ? `<title>${escapeXml(options.title)}</title>` : '';
  const defsEl = bgFragment.defs ? `<defs>${bgFragment.defs}</defs>` : '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    titleEl,
    defsEl,
    bgFragment.elements,
    imageFragments.length > 0 ? `<g id="tracemind-reference-images">${imageFragments.join('')}</g>` : '',
    `<g id="tracemind-strokes">${strokeFragments.join('')}</g>`,
    aiOverlaySvg,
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

    const rawRefs = Array.isArray(rawPage.referenceImages) ? rawPage.referenceImages : [];
    const referenceImages: PageReferenceImage[] = [];
    for (const item of rawRefs) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (
        typeof obj.dataUrl === 'string' &&
        obj.dataUrl.startsWith('data:image/') &&
        typeof obj.x === 'number' &&
        Number.isFinite(obj.x) &&
        typeof obj.y === 'number' &&
        Number.isFinite(obj.y) &&
        typeof obj.width === 'number' &&
        Number.isFinite(obj.width) &&
        typeof obj.height === 'number' &&
        Number.isFinite(obj.height)
      ) {
        referenceImages.push({
          id: typeof obj.id === 'string' && obj.id ? obj.id : crypto.randomUUID(),
          dataUrl: obj.dataUrl,
          naturalWidth:
            typeof obj.naturalWidth === 'number' && obj.naturalWidth > 0
              ? obj.naturalWidth
              : Math.round(obj.width),
          naturalHeight:
            typeof obj.naturalHeight === 'number' && obj.naturalHeight > 0
              ? obj.naturalHeight
              : Math.round(obj.height),
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          opacity:
            typeof obj.opacity === 'number' && Number.isFinite(obj.opacity)
              ? Math.max(0.05, Math.min(1, obj.opacity))
              : 0.95,
          ...(typeof obj.name === 'string' ? { name: obj.name } : {}),
          importedAt:
            typeof obj.importedAt === 'number' && Number.isFinite(obj.importedAt)
              ? obj.importedAt
              : now,
        });
      }
    }

    const page: PageDocument = {
      id: newPageId,
      title: rawTitle,
      order: startingOrder + results.length,
      background,
      folderId: mappedFolderId,
      ...(typeof rawPage.pageWidth === 'number' && rawPage.pageWidth >= 320
        ? { pageWidth: Math.round(rawPage.pageWidth) }
        : {}),
      ...(typeof rawPage.pageHeight === 'number' && rawPage.pageHeight >= 320
        ? { pageHeight: Math.round(rawPage.pageHeight) }
        : {}),
      ...(referenceImages.length > 0 ? { referenceImages } : {}),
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

      const rawShape = st.shape as Record<string, unknown> | undefined;
      const validShapeKind =
        rawShape &&
        (rawShape.kind === 'rect' ||
          rawShape.kind === 'ellipse' ||
          rawShape.kind === 'line' ||
          rawShape.kind === 'arrow') &&
        typeof rawShape.x === 'number' &&
        Number.isFinite(rawShape.x) &&
        typeof rawShape.y === 'number' &&
        Number.isFinite(rawShape.y) &&
        typeof rawShape.width === 'number' &&
        Number.isFinite(rawShape.width) &&
        typeof rawShape.height === 'number' &&
        Number.isFinite(rawShape.height);

      const parsedShape: CanvasShapeData | undefined = validShapeKind
        ? {
            kind: rawShape.kind as ShapeKind,
            x: Number(rawShape.x),
            y: Number(rawShape.y),
            width: Number(rawShape.width),
            height: Number(rawShape.height),
            ...(typeof rawShape.filled === 'boolean' ? { filled: rawShape.filled } : {}),
          }
        : undefined;

      // Drop only records that contain neither drawable points nor textAnnotation/shape objects
      if (points.length === 0 && !hasValidText && !parsedShape) {
        continue;
      }

      const rawBbox = st.bbox as Record<string, unknown> | undefined;
      const hasValidBbox =
        rawBbox &&
        typeof rawBbox.minX === 'number' &&
        Number.isFinite(rawBbox.minX) &&
        typeof rawBbox.minY === 'number' &&
        Number.isFinite(rawBbox.minY) &&
        typeof rawBbox.maxX === 'number' &&
        Number.isFinite(rawBbox.maxX) &&
        typeof rawBbox.maxY === 'number' &&
        Number.isFinite(rawBbox.maxY);

      const baseStroke: Stroke = {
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
        ...(parsedShape ? { shape: parsedShape } : {}),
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
                ...(rawAnn.align === 'left' || rawAnn.align === 'center'
                  ? { align: rawAnn.align }
                  : {}),
              },
            }
          : {}),
      };

      strokes.push(
        hasValidBbox
          ? baseStroke
          : {
              ...baseStroke,
              bbox: computeObjectBoundingBox(baseStroke),
            },
      );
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
