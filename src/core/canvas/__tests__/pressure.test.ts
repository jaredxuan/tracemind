import { describe, expect, it } from 'vitest';
import { StrokeInputProcessor, normalizePointerKind } from '../pressure.ts';

describe('normalizePointerKind', () => {
  it('recognizes pen, touch, and falls back to mouse', () => {
    expect(normalizePointerKind('pen')).toBe('pen');
    expect(normalizePointerKind('touch')).toBe('touch');
    expect(normalizePointerKind('mouse')).toBe('mouse');
    expect(normalizePointerKind('unknown')).toBe('mouse');
  });
});

describe('StrokeInputProcessor', () => {
  it('filters out jitter samples closer than minDistance', () => {
    const processor = new StrokeInputProcessor({ minDistance: 2 });
    const start = processor.start({
      x: 10,
      y: 10,
      pressure: 0.5,
      pointerType: 'mouse',
      t: 100,
    });
    expect(start.x).toBe(10);

    const tooClose = processor.push({
      x: 10.5,
      y: 10.5,
      pressure: 0.5,
      pointerType: 'mouse',
      t: 116,
    });
    expect(tooClose).toBeNull();

    const accepted = processor.push({
      x: 15,
      y: 10,
      pressure: 0.5,
      pointerType: 'mouse',
      t: 116,
    });
    expect(accepted).not.toBeNull();
    expect(processor.finish().length).toBe(2);
  });

  it('produces thinner synthetic pressure for faster mouse sweeps than slow strokes', () => {
    const slowProcessor = new StrokeInputProcessor();
    slowProcessor.start({ x: 0, y: 0, pressure: 0.5, pointerType: 'mouse', t: 0 });
    for (let i = 1; i <= 10; i += 1) {
      slowProcessor.push({
        x: i * 4,
        y: 0,
        pressure: 0.5,
        pointerType: 'mouse',
        t: i * 40, // 0.1 px/ms
      });
    }
    const slowPoints = slowProcessor.finish();
    const slowLast = slowPoints[slowPoints.length - 1]!;

    const fastProcessor = new StrokeInputProcessor();
    fastProcessor.start({ x: 0, y: 0, pressure: 0.5, pointerType: 'mouse', t: 0 });
    for (let i = 1; i <= 10; i += 1) {
      fastProcessor.push({
        x: i * 35,
        y: 0,
        pressure: 0.5,
        pointerType: 'mouse',
        t: i * 10, // 3.5 px/ms
      });
    }
    const fastPoints = fastProcessor.finish();
    const fastLast = fastPoints[fastPoints.length - 1]!;

    expect(slowLast.pressure).toBeGreaterThan(fastLast.pressure);
  });

  it('tracks and smooths real hardware stylus pressure', () => {
    const processor = new StrokeInputProcessor({ penPressureSmoothing: 0.5 });
    const p0 = processor.start({ x: 0, y: 0, pressure: 0.2, pointerType: 'pen', t: 0 });
    expect(p0.pressure).toBeCloseTo(0.2, 5);

    const p1 = processor.push({ x: 10, y: 0, pressure: 0.8, pointerType: 'pen', t: 16 });
    expect(p1).not.toBeNull();
    // EMA 0.2 * 0.5 + 0.8 * 0.5 = 0.5
    expect(p1!.pressure).toBeCloseTo(0.5, 5);

    const p2 = processor.push({ x: 20, y: 0, pressure: 0.8, pointerType: 'pen', t: 32 });
    expect(p2!.pressure).toBeCloseTo(0.65, 5);
  });
});
