import { describe, expect, it } from 'vitest';
import {
  clampImageRectToPage,
  computeFittedImageRect,
  isSupportedImageFile,
} from '../imageUtils.ts';
import type { PageReferenceImage } from '../types.ts';
import { exportPageToSvgString, parseWorkspaceBackupBundle, serializeWorkspaceBackup } from '../../export/index.ts';
import { createDefaultPage } from '../../storage/index.ts';
import { computeCanvasAnchorContext } from '../../vision/index.ts';

describe('Screenshot & Reference Image Utilities', () => {
  it('fits wide and portrait screenshots inside canonical sheets preserving aspect ratio', () => {
    const wide = computeFittedImageRect(1920, 1080, 1280, 720, 0.84, 0);
    expect(wide.width).toBeLessThanOrEqual(1280);
    expect(wide.height).toBeLessThanOrEqual(720);
    expect(wide.width / wide.height).toBeCloseTo(16 / 9, 1);

    const tall = computeFittedImageRect(1080, 2400, 1280, 720, 0.84, 0);
    expect(tall.height).toBeLessThanOrEqual(720 * 0.84 + 2);
    expect(tall.width / tall.height).toBeCloseTo(1080 / 2400, 1);
    expect(tall.x).toBeGreaterThan(200);
  });

  it('clamps moved/resized rectangles and validates image file extensions & MIME types', () => {
    const clamped = clampImageRectToPage(
      { x: -1200, y: 2000, width: 300, height: 200 },
      1280,
      720,
    );
    expect(clamped.x).toBeGreaterThanOrEqual(-268);
    expect(clamped.y).toBeLessThanOrEqual(720);

    expect(isSupportedImageFile({ type: 'image/png', name: 'snip.png' })).toBe(true);
    expect(isSupportedImageFile({ type: '', name: 'photo.webp' })).toBe(true);
    expect(isSupportedImageFile({ type: 'text/plain', name: 'notes.txt' })).toBe(false);
  });

  it('embeds imported screenshots cleanly into SVG exports, JSON backups, and AI spatial anchor context', () => {
    const sampleImg: PageReferenceImage = {
      id: 'img-ref-1',
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      naturalWidth: 800,
      naturalHeight: 600,
      x: 240,
      y: 120,
      width: 640,
      height: 480,
      opacity: 0.9,
      name: 'problem.png',
      importedAt: 1700000000000,
    };

    const svg = exportPageToSvgString({
      width: 1280,
      height: 720,
      strokes: [],
      referenceImages: [sampleImg],
      background: 'dots',
      theme: 'light',
      includeBackground: true,
    });
    expect(svg).toContain('id="tracemind-reference-images"');
    expect(svg).toContain('<image href="data:image/png;base64,');
    expect(svg).toContain('opacity="0.90"');

    const anchorCtx = computeCanvasAnchorContext([], 1280, 720, [sampleImg]);
    expect(anchorCtx).toContain('Imported Image #1 Bounds: x=240..880, y=120..600');

    const page = {
      ...createDefaultPage(0, 'Screenshot Note', 'dots', null, 1280, 720),
      referenceImages: [sampleImg],
    };
    const json = serializeWorkspaceBackup([{ page, strokes: [] }], 'page');
    const restored = parseWorkspaceBackupBundle(json, 0, 0);
    expect(restored.pages[0]?.page.referenceImages).toHaveLength(1);
    expect(restored.pages[0]?.page.referenceImages?.[0]?.name).toBe('problem.png');
  });
});
