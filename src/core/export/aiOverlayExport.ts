import { clampTraceLabelCoordinates } from '../ai/commitToCanvas.ts';
import type { TraceAnchorItem, TraceLabelItem, TracePathStep } from '../ai/types.ts';
import { pickContrastingInkColor, resolveStrokeDisplayColor } from '../canvas/strokeRenderer.ts';
import type { ThemeMode } from '../canvas/types.ts';

export interface AiOverlayExportData {
  readonly traceAnchors?: readonly TraceAnchorItem[];
  readonly tracePaths: readonly TracePathStep[];
  readonly traceLabels: readonly TraceLabelItem[];
  readonly vectorOffset?: { readonly dx: number; readonly dy: number };
  readonly defaultColor: string;
  readonly opacity?: number;
}

interface AnchorExportLayout {
  readonly ax: number;
  readonly ay: number;
  readonly ringRadius: number;
  readonly badgeRadius: number;
  readonly color: string;
  readonly numberTextColor: '#18181b' | '#ffffff';
  readonly numberText: string;
  readonly titleText: string;
  readonly pillX: number;
  readonly pillY: number;
  readonly pillWidth: number;
  readonly pillHeight: number;
  readonly pillFill: string;
  readonly pillTextColor: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateTitleForExport(rawTitle: string, maxChars = 22): string {
  const trimmed = rawTitle.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

function estimateCompactPillWidth(text: string, fontSize = 11): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0x2e80 ? 1.04 : 0.62;
  }
  return Math.max(36, Math.round(units * fontSize + 18));
}

function computeAnchorExportLayout(
  anchor: TraceAnchorItem,
  width: number,
  height: number,
  theme: ThemeMode,
  defaultColor: string,
): AnchorExportLayout {
  const ringRadius = Math.max(22, Math.min(68, anchor.radius ?? 36));
  const badgeRadius = 13;
  const minCenter = badgeRadius + 4;
  const ax = Math.max(minCenter, Math.min(Math.max(minCenter, width - minCenter), anchor.x));
  const ay = Math.max(minCenter, Math.min(Math.max(minCenter, height - minCenter), anchor.y));
  const color = resolveStrokeDisplayColor(anchor.color ?? defaultColor, theme);
  const titleText = truncateTitleForExport(anchor.title || `关键点 ${anchor.number}`);
  const pillWidth = Math.min(Math.max(48, width - 16), estimateCompactPillWidth(titleText, 11));
  const pillHeight = 22;
  const maxPillX = Math.max(8, width - pillWidth - 8);
  const pillX = Math.max(8, Math.min(maxPillX, Math.round(ax - pillWidth / 2)));
  const belowY = ay + badgeRadius + 6;
  const pillY =
    belowY + pillHeight <= height - 8
      ? Math.round(belowY)
      : Math.max(8, Math.round(ay - badgeRadius - 6 - pillHeight));

  return {
    ax,
    ay,
    ringRadius,
    badgeRadius,
    color,
    numberTextColor: pickContrastingInkColor(color),
    numberText: String(anchor.number),
    titleText,
    pillX,
    pillY,
    pillWidth,
    pillHeight,
    pillFill: theme === 'dark' ? 'rgba(244, 244, 245, 0.94)' : 'rgba(24, 24, 27, 0.9)',
    pillTextColor: theme === 'dark' ? '#18181b' : '#ffffff',
  };
}

/**
 * Draws AI vector paths, text labels, and numbered callout anchors onto a Canvas 2D export surface.
 */
export function drawAiOverlayToContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: ThemeMode,
  overlay: AiOverlayExportData,
): void {
  const opacity = Math.max(0, Math.min(1, overlay.opacity ?? 0.92));
  const haloColor = theme === 'dark' ? '#1e2126' : '#f9f5ec';
  const vecDx = overlay.vectorOffset?.dx ?? 0;
  const vecDy = overlay.vectorOffset?.dy ?? 0;

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (overlay.tracePaths.length > 0 || overlay.traceLabels.length > 0) {
    ctx.save();
    if (vecDx !== 0 || vecDy !== 0) {
      ctx.translate(vecDx, vecDy);
    }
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

  for (const anchor of overlay.traceAnchors ?? []) {
    const layout = computeAnchorExportLayout(anchor, width, height, theme, overlay.defaultColor);

    ctx.save();
    ctx.beginPath();
    ctx.arc(layout.ax, layout.ay, layout.ringRadius, 0, Math.PI * 2);
    ctx.globalAlpha = opacity * 0.08;
    ctx.fillStyle = layout.color;
    ctx.fill();
    ctx.globalAlpha = opacity * 0.72;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = layout.color;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(layout.ax, layout.ay, layout.badgeRadius, 0, Math.PI * 2);
    ctx.fillStyle = layout.color;
    ctx.fill();
    ctx.lineWidth = 2.25;
    ctx.strokeStyle = haloColor;
    ctx.stroke();
    ctx.font = '700 12px "Inter", "PingFang SC", system-ui, sans-serif';
    ctx.fillStyle = layout.numberTextColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(layout.numberText, layout.ax, layout.ay + 0.5);
    ctx.restore();

    if (layout.titleText) {
      ctx.save();
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(layout.pillX, layout.pillY, layout.pillWidth, layout.pillHeight, 6);
      } else {
        ctx.rect(layout.pillX, layout.pillY, layout.pillWidth, layout.pillHeight);
      }
      ctx.fillStyle = layout.pillFill;
      ctx.fill();
      ctx.font = '500 11px "Inter", "PingFang SC", system-ui, sans-serif';
      ctx.fillStyle = layout.pillTextColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        layout.titleText,
        layout.pillX + layout.pillWidth / 2,
        layout.pillY + layout.pillHeight / 2 + 0.5,
      );
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Serializes AI vector paths, text labels, and numbered callout anchors as SVG markup.
 */
export function buildAiOverlaySvgFragment(
  width: number,
  height: number,
  theme: ThemeMode,
  haloColor: string,
  overlay: AiOverlayExportData,
): string {
  const overlayOpacity = Math.max(0, Math.min(1, overlay.opacity ?? 0.92));
  const vecDx = overlay.vectorOffset?.dx ?? 0;
  const vecDy = overlay.vectorOffset?.dy ?? 0;
  const vectorInner: string[] = [];

  for (const step of overlay.tracePaths) {
    const color = resolveStrokeDisplayColor(step.color ?? overlay.defaultColor, theme);
    vectorInner.push(
      `<path d="${escapeXml(step.d)}" fill="none" stroke="${escapeXml(color)}" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }

  for (const label of overlay.traceLabels) {
    const clamped = clampTraceLabelCoordinates(label.x, label.y, width, height);
    const color = resolveStrokeDisplayColor(label.color, theme);
    const haloWidth = Math.max(3, Math.round(label.fontSize * 0.22));
    vectorInner.push(
      `<text x="${clamped.x.toFixed(1)}" y="${clamped.y.toFixed(1)}" fill="${escapeXml(color)}" stroke="${haloColor}" stroke-width="${haloWidth}" stroke-linejoin="round" font-size="${label.fontSize}" font-weight="600" text-anchor="middle" dominant-baseline="central" style="paint-order:stroke;font-family:'Segoe Print','KaiTi','STKaiti','PingFang SC',cursive,sans-serif">${escapeXml(label.text)}</text>`,
    );
  }

  const anchorInner: string[] = [];
  for (const anchor of overlay.traceAnchors ?? []) {
    const layout = computeAnchorExportLayout(anchor, width, height, theme, overlay.defaultColor);
    const pillBgSvg = theme === 'dark' ? '#f4f4f5' : '#18181b';
    const pillOpacity = theme === 'dark' ? '0.94' : '0.9';
    anchorInner.push(
      [
        `<g data-anchor-number="${anchor.number}">`,
        `<circle cx="${layout.ax.toFixed(1)}" cy="${layout.ay.toFixed(1)}" r="${layout.ringRadius.toFixed(1)}" fill="${escapeXml(layout.color)}" fill-opacity="0.08" stroke="${escapeXml(layout.color)}" stroke-opacity="0.72" stroke-width="1.5" stroke-dasharray="4 4" />`,
        `<circle cx="${layout.ax.toFixed(1)}" cy="${layout.ay.toFixed(1)}" r="${layout.badgeRadius}" fill="${escapeXml(layout.color)}" stroke="${haloColor}" stroke-width="2.25" />`,
        `<text x="${layout.ax.toFixed(1)}" y="${layout.ay.toFixed(1)}" fill="${layout.numberTextColor}" font-size="12" font-weight="700" text-anchor="middle" dominant-baseline="central" style="font-family:'Inter','PingFang SC',sans-serif">${escapeXml(layout.numberText)}</text>`,
        layout.titleText
          ? `<rect x="${layout.pillX.toFixed(1)}" y="${layout.pillY.toFixed(1)}" width="${layout.pillWidth.toFixed(1)}" height="${layout.pillHeight}" rx="6" fill="${pillBgSvg}" fill-opacity="${pillOpacity}" /><text x="${(layout.pillX + layout.pillWidth / 2).toFixed(1)}" y="${(layout.pillY + layout.pillHeight / 2).toFixed(1)}" fill="${layout.pillTextColor}" font-size="11" font-weight="500" text-anchor="middle" dominant-baseline="central" style="font-family:'Inter','PingFang SC',sans-serif">${escapeXml(layout.titleText)}</text>`
          : '',
        `</g>`,
      ]
        .filter(Boolean)
        .join(''),
    );
  }

  const combined: string[] = [];
  if (vectorInner.length > 0) {
    const transformAttr =
      vecDx !== 0 || vecDy !== 0 ? ` transform="translate(${vecDx.toFixed(1)} ${vecDy.toFixed(1)})"` : '';
    combined.push(`<g id="tracemind-ai-vectors"${transformAttr}>${vectorInner.join('')}</g>`);
  }
  if (anchorInner.length > 0) {
    combined.push(`<g id="tracemind-ai-anchors">${anchorInner.join('')}</g>`);
  }

  return combined.length > 0
    ? `<g id="tracemind-ai-overlay" opacity="${overlayOpacity.toFixed(2)}">${combined.join('')}</g>`
    : '';
}
