import {
  DEFAULT_CANONICAL_PAGE_HEIGHT,
  DEFAULT_CANONICAL_PAGE_WIDTH,
  type PageDocument,
  type Point,
} from './types.ts';

export const MIN_VIEWPORT_SCALE = 0.5;
export const MAX_VIEWPORT_SCALE = 3.0;
export const DEFAULT_VIEWPORT_SCALE = 1.0;
export const DEFAULT_VIEWPORT_PAN_MARGIN = 40;

export interface ViewportState {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface ViewportBoundsOptions {
  readonly panMargin?: number;
}

/**
 * Resolves canonical fixed paper dimensions for a page, falling back gracefully for
 * legacy pages stored prior to canonical Page Space decoupling.
 */
export function resolvePageDimensions(
  page: Pick<PageDocument, 'pageWidth' | 'pageHeight'> | undefined | null,
  fallbackViewport?: { readonly width: number; readonly height: number },
): { readonly pageWidth: number; readonly pageHeight: number } {
  if (
    page &&
    typeof page.pageWidth === 'number' &&
    Number.isFinite(page.pageWidth) &&
    page.pageWidth >= 320 &&
    typeof page.pageHeight === 'number' &&
    Number.isFinite(page.pageHeight) &&
    page.pageHeight >= 320
  ) {
    return {
      pageWidth: Math.round(page.pageWidth),
      pageHeight: Math.round(page.pageHeight),
    };
  }
  if (
    fallbackViewport &&
    Number.isFinite(fallbackViewport.width) &&
    fallbackViewport.width >= 320 &&
    Number.isFinite(fallbackViewport.height) &&
    fallbackViewport.height >= 320
  ) {
    return {
      pageWidth: Math.round(fallbackViewport.width),
      pageHeight: Math.round(fallbackViewport.height),
    };
  }
  return {
    pageWidth: DEFAULT_CANONICAL_PAGE_WIDTH,
    pageHeight: DEFAULT_CANONICAL_PAGE_HEIGHT,
  };
}

/**
 * Computes initial bounded fit-to-screen viewport for a canonical paper sheet inside
 * arbitrary browser window dimensions while preserving native 1:1 scale when space allows.
 */
export function computeFitPageViewport(
  pageWidth: number,
  pageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): ViewportState {
  const safePageW = Math.max(1, pageWidth);
  const safePageH = Math.max(1, pageHeight);
  const safeViewW = Math.max(1, viewportWidth);
  const safeViewH = Math.max(1, viewportHeight);
  const rawFitScale = Math.min(1.0, safeViewW / safePageW, safeViewH / safePageH);
  const scale = clampZoomScale(rawFitScale);
  return {
    scale,
    offsetX: (safeViewW - safePageW * scale) / 2,
    offsetY: (safeViewH - safePageH * scale) / 2,
  };
}

export function clampZoomScale(scale: number): number {
  if (!Number.isFinite(scale)) {
    return DEFAULT_VIEWPORT_SCALE;
  }
  if (scale < MIN_VIEWPORT_SCALE) {
    return MIN_VIEWPORT_SCALE;
  }
  if (scale > MAX_VIEWPORT_SCALE) {
    return MAX_VIEWPORT_SCALE;
  }
  return scale;
}

export function createDefaultViewport(
  pageWidth?: number,
  pageHeight?: number,
  viewportWidth?: number,
  viewportHeight?: number,
): ViewportState {
  if (
    pageWidth !== undefined &&
    pageHeight !== undefined &&
    viewportWidth !== undefined &&
    viewportHeight !== undefined
  ) {
    return computeFitPageViewport(pageWidth, pageHeight, viewportWidth, viewportHeight);
  }
  return {
    scale: DEFAULT_VIEWPORT_SCALE,
    offsetX: 0,
    offsetY: 0,
  };
}

/**
 * Maps screen-space CSS pixel coordinates (relative to the canvas container)
 * back into canonical fixed Page Space coordinates.
 */
export function screenToPage(
  screenX: number,
  screenY: number,
  viewport: ViewportState,
): Point {
  const safeScale = clampZoomScale(viewport.scale);
  return {
    x: (screenX - viewport.offsetX) / safeScale,
    y: (screenY - viewport.offsetY) / safeScale,
  };
}

/**
 * Maps canonical Page Space coordinates into screen-space CSS pixels
 * relative to the canvas container.
 */
export function pageToScreen(
  pageX: number,
  pageY: number,
  viewport: ViewportState,
): Point {
  const safeScale = clampZoomScale(viewport.scale);
  return {
    x: pageX * safeScale + viewport.offsetX,
    y: pageY * safeScale + viewport.offsetY,
  };
}

function clampAxisOffset(
  rawOffset: number,
  pageLength: number,
  viewportLength: number,
  scale: number,
  panMargin: number,
): number {
  const safePageLen = Math.max(1, pageLength);
  const safeViewLen = Math.max(1, viewportLength);
  const scaledLength = safePageLen * scale;

  // Keep paper cleanly centered whenever its scaled span fits inside the viewport (including scale <= 1.0)
  if (scale <= 1 && scaledLength <= safeViewLen) {
    return (safeViewLen - scaledLength) / 2;
  }
  if (scaledLength <= safeViewLen) {
    return (safeViewLen - scaledLength) / 2;
  }

  const safeMargin = Math.max(0, Math.min(panMargin, safeViewLen * 0.25));
  const minOffset = safeViewLen - scaledLength - safeMargin;
  const maxOffset = safeMargin;

  if (!Number.isFinite(rawOffset)) {
    return (safeViewLen - scaledLength) / 2;
  }
  if (rawOffset < minOffset) {
    return minOffset;
  }
  if (rawOffset > maxOffset) {
    return maxOffset;
  }
  return rawOffset;
}

/**
 * Enforces bounded single-sheet viewport constraints:
 * - Scale clamped strictly to [0.5, 3.0]
 * - Centered sheet when scale <= 1.0 (and fitting in viewport)
 * - Bounded pan range when zoomed in so paper edges retain comfortable margin and never leave view
 */
export function clampViewport(
  state: ViewportState,
  pageWidth: number,
  pageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  options?: ViewportBoundsOptions,
): ViewportState {
  const scale = clampZoomScale(state.scale);
  const panMargin = options?.panMargin ?? DEFAULT_VIEWPORT_PAN_MARGIN;

  return {
    scale,
    offsetX: clampAxisOffset(state.offsetX, pageWidth, viewportWidth, scale, panMargin),
    offsetY: clampAxisOffset(state.offsetY, pageHeight, viewportHeight, scale, panMargin),
  };
}

/**
 * Zooms to `targetScale` while keeping the page coordinate currently under `(anchorScreenX, anchorScreenY)`
 * pinned to that exact screen position, then enforces bounded viewport constraints.
 */
export function zoomAtPoint(
  current: ViewportState,
  targetScale: number,
  anchorScreenX: number,
  anchorScreenY: number,
  pageWidth: number,
  pageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  options?: ViewportBoundsOptions,
): ViewportState {
  const nextScale = clampZoomScale(targetScale);
  const anchorPage = screenToPage(anchorScreenX, anchorScreenY, current);

  const rawOffsetX = anchorScreenX - anchorPage.x * nextScale;
  const rawOffsetY = anchorScreenY - anchorPage.y * nextScale;

  return clampViewport(
    {
      scale: nextScale,
      offsetX: rawOffsetX,
      offsetY: rawOffsetY,
    },
    pageWidth,
    pageHeight,
    viewportWidth,
    viewportHeight,
    options,
  );
}

/**
 * Applies a screen-space pan delta and clamps to paper boundaries.
 */
export function panViewport(
  current: ViewportState,
  deltaScreenX: number,
  deltaScreenY: number,
  pageWidth: number,
  pageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  options?: ViewportBoundsOptions,
): ViewportState {
  return clampViewport(
    {
      scale: current.scale,
      offsetX: current.offsetX + deltaScreenX,
      offsetY: current.offsetY + deltaScreenY,
    },
    pageWidth,
    pageHeight,
    viewportWidth,
    viewportHeight,
    options,
  );
}

/**
 * Computes the Page Space hit radius for the vector eraser so screen-space eraser feel
 * stays consistent across all zoom levels.
 */
export function computePageEraserRadius(
  eraserDiameterPx: number,
  scale: number,
): number {
  const safeScale = clampZoomScale(scale);
  return Math.max(1, eraserDiameterPx / 2) / safeScale;
}

/**
 * Steps zoom cleanly along quantized intervals (default 25%) for toolbar +/- buttons.
 */
export function stepZoomScale(
  currentScale: number,
  direction: 1 | -1,
  step = 0.25,
): number {
  const safeCurrent = clampZoomScale(currentScale);
  const safeStep = Math.max(0.05, step);
  const eps = 1e-4;
  const target =
    direction > 0
      ? Math.floor((safeCurrent + eps) / safeStep + 1) * safeStep
      : Math.ceil((safeCurrent - eps) / safeStep - 1) * safeStep;
  return clampZoomScale(Number(target.toFixed(4)));
}
