import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEWPORT_PAN_MARGIN,
  MAX_VIEWPORT_SCALE,
  MIN_VIEWPORT_SCALE,
  clampViewport,
  clampZoomScale,
  computePageEraserRadius,
  createDefaultViewport,
  pageToScreen,
  panViewport,
  screenToPage,
  stepZoomScale,
  zoomAtPoint,
  type ViewportState,
} from '../viewport.ts';

describe('canvas bounded viewport math', () => {
  it('enforces strict [0.5, 3.0] zoom bounds and default viewport state', () => {
    expect(MIN_VIEWPORT_SCALE).toBe(0.5);
    expect(MAX_VIEWPORT_SCALE).toBe(3.0);
    expect(createDefaultViewport()).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });

    expect(clampZoomScale(0.1)).toBe(0.5);
    expect(clampZoomScale(0.5)).toBe(0.5);
    expect(clampZoomScale(1.75)).toBe(1.75);
    expect(clampZoomScale(4.5)).toBe(3.0);
    expect(clampZoomScale(Number.NaN)).toBe(1.0);
  });

  it('maintains exact invertibility between screenToPage and pageToScreen', () => {
    const viewports: ViewportState[] = [
      { scale: 1, offsetX: 0, offsetY: 0 },
      { scale: 0.5, offsetX: 320, offsetY: 180 },
      { scale: 2.5, offsetX: -412.5, offsetY: -195.25 },
      { scale: 3.0, offsetX: 28, offsetY: -840 },
    ];

    for (const vp of viewports) {
      const originalScreen = { x: 487.3, y: 319.8 };
      const pagePt = screenToPage(originalScreen.x, originalScreen.y, vp);
      const roundTrippedScreen = pageToScreen(pagePt.x, pagePt.y, vp);

      expect(roundTrippedScreen.x).toBeCloseTo(originalScreen.x, 8);
      expect(roundTrippedScreen.y).toBeCloseTo(originalScreen.y, 8);

      const originalPage = { x: 712, y: 540 };
      const screenPt = pageToScreen(originalPage.x, originalPage.y, vp);
      const roundTrippedPage = screenToPage(screenPt.x, screenPt.y, vp);

      expect(roundTrippedPage.x).toBeCloseTo(originalPage.x, 8);
      expect(roundTrippedPage.y).toBeCloseTo(originalPage.y, 8);
    }
  });

  it('keeps the cursor / pinch anchor point pinned during zoomAtPoint', () => {
    const pageW = 1280;
    const pageH = 720;
    const viewW = 1280;
    const viewH = 720;
    const start: ViewportState = { scale: 1.0, offsetX: 0, offsetY: 0 };

    const anchorScreen = { x: 420, y: 260 };
    const anchorPageBefore = screenToPage(anchorScreen.x, anchorScreen.y, start);

    const zoomedIn = zoomAtPoint(
      start,
      2.2,
      anchorScreen.x,
      anchorScreen.y,
      pageW,
      pageH,
      viewW,
      viewH,
    );
    expect(zoomedIn.scale).toBe(2.2);

    const screenAfterZoomIn = pageToScreen(anchorPageBefore.x, anchorPageBefore.y, zoomedIn);
    expect(screenAfterZoomIn.x).toBeCloseTo(anchorScreen.x, 6);
    expect(screenAfterZoomIn.y).toBeCloseTo(anchorScreen.y, 6);

    // Zoom again at another cursor anchor while already zoomed & panned
    const anchor2 = { x: 780, y: 510 };
    const anchor2PageBefore = screenToPage(anchor2.x, anchor2.y, zoomedIn);
    const zoomedFurther = zoomAtPoint(
      zoomedIn,
      2.9,
      anchor2.x,
      anchor2.y,
      pageW,
      pageH,
      viewW,
      viewH,
    );
    const screen2After = pageToScreen(anchor2PageBefore.x, anchor2PageBefore.y, zoomedFurther);
    expect(screen2After.x).toBeCloseTo(anchor2.x, 6);
    expect(screen2After.y).toBeCloseTo(anchor2.y, 6);
  });

  it('centers paper when scale <= 1.0 and bounds panning when zoomed in', () => {
    const pageW = 1000;
    const pageH = 800;
    const viewW = 1000;
    const viewH = 800;

    // Even with extreme stray offsets, scale <= 1.0 centers the sheet
    const zoomedOut = clampViewport(
      { scale: 0.6, offsetX: 5000, offsetY: -5000 },
      pageW,
      pageH,
      viewW,
      viewH,
    );
    expect(zoomedOut.scale).toBe(0.6);
    expect(zoomedOut.offsetX).toBeCloseTo((1000 - 600) / 2, 6);
    expect(zoomedOut.offsetY).toBeCloseTo((800 - 480) / 2, 6);

    const atDefault = clampViewport(
      { scale: 1.0, offsetX: -300, offsetY: 250 },
      pageW,
      pageH,
      viewW,
      viewH,
    );
    expect(atDefault).toEqual({ scale: 1.0, offsetX: 0, offsetY: 0 });

    // Zoomed in at 2.0x -> scaled size is 2000 x 1600
    const margin = DEFAULT_VIEWPORT_PAN_MARGIN;
    const clampedRightPull = panViewport(
      { scale: 2.0, offsetX: 0, offsetY: 0 },
      9999,
      9999,
      pageW,
      pageH,
      viewW,
      viewH,
    );
    expect(clampedRightPull.offsetX).toBe(margin);
    expect(clampedRightPull.offsetY).toBe(margin);

    const clampedLeftPull = panViewport(
      { scale: 2.0, offsetX: 0, offsetY: 0 },
      -9999,
      -9999,
      pageW,
      pageH,
      viewW,
      viewH,
    );
    expect(clampedLeftPull.offsetX).toBe(viewW - pageW * 2.0 - margin);
    expect(clampedLeftPull.offsetY).toBe(viewH - pageH * 2.0 - margin);
  });

  it('compensates page-space eraser radius by 1/scale and quantizes button zoom steps', () => {
    expect(computePageEraserRadius(20, 1.0)).toBe(10);
    expect(computePageEraserRadius(20, 2.5)).toBeCloseTo(4, 6);
    expect(computePageEraserRadius(20, 0.5)).toBeCloseTo(20, 6);

    expect(stepZoomScale(1.0, 1)).toBe(1.25);
    expect(stepZoomScale(1.18, 1)).toBe(1.25);
    expect(stepZoomScale(1.18, -1)).toBe(1.0);
    expect(stepZoomScale(3.0, 1)).toBe(3.0);
    expect(stepZoomScale(0.5, -1)).toBe(0.5);
  });
});
