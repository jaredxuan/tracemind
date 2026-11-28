import { describe, expect, it } from 'vitest';
import {
  computeStrokeOutline,
  getStrokeOptions,
  getSvgPathFromOutline,
  resolveStrokeDisplayColor,
} from '../strokeRenderer.ts';
import type { StrokePoint, StrokeStyle } from '../types.ts';

describe('strokeRenderer', () => {
  it('generates variable-width outline points and valid SVG path from pressure samples', () => {
    const style: StrokeStyle = { tool: 'pen', color: '#18181b', size: 8, opacity: 1 };
    const points: StrokePoint[] = [
      { x: 0, y: 0, pressure: 0.2, t: 0 },
      { x: 20, y: 10, pressure: 0.85, t: 16 },
      { x: 45, y: 15, pressure: 0.3, t: 32 },
    ];

    const outline = computeStrokeOutline(points, style, true);
    expect(outline.length).toBeGreaterThan(6);

    const svgPath = getSvgPathFromOutline(outline);
    expect(svgPath.startsWith('M ')).toBe(true);
    expect(svgPath.endsWith(' Z')).toBe(true);
  });

  it('uses distinct options for pen vs highlighter and disables taper on single dots', () => {
    const penOpts = getStrokeOptions(
      { tool: 'pen', color: '#18181b', size: 6, opacity: 1 },
      5,
      true,
    );
    const dotOpts = getStrokeOptions(
      { tool: 'pen', color: '#18181b', size: 6, opacity: 1 },
      1,
      true,
    );
    const highlighterOpts = getStrokeOptions(
      { tool: 'highlighter', color: '#fde047', size: 22, opacity: 0.34 },
      5,
      true,
    );

    expect(penOpts.thinning).toBeGreaterThan(highlighterOpts.thinning ?? 0);
    expect(dotOpts.start?.taper).toBe(0);
    expect(highlighterOpts.end?.taper).toBe(0);
  });

  it('adapts primary neutral ink polarity between light and dark themes', () => {
    expect(resolveStrokeDisplayColor('#18181b', 'dark')).toBe('#f4f4f5');
    expect(resolveStrokeDisplayColor('#f4f4f5', 'light')).toBe('#18181b');
    expect(resolveStrokeDisplayColor('#dc2626', 'dark')).toBe('#dc2626');
  });
});
