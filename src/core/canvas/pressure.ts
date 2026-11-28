import type { PointerKind, RawPointerSample, StrokePoint } from './types.ts';

export interface PressureProcessorOptions {
  /** Minimum distance (CSS px) before accepting a new sample. */
  readonly minDistance?: number;
  /** EMA smoothing factor (0..1] for hardware stylus pressure. */
  readonly penPressureSmoothing?: number;
  /** EMA smoothing factor (0..1] for velocity-derived synthetic pressure. */
  readonly velocityPressureSmoothing?: number;
  /** Velocity (px/ms) at which synthetic mouse pressure reaches minimum thickness. */
  readonly maxVelocityPxPerMs?: number;
  /** Minimum normalized pressure clamp. */
  readonly minPressure?: number;
  /** Maximum normalized pressure clamp. */
  readonly maxPressure?: number;
  /** Whether pressure variation is active (false produces uniform neutral ink). */
  readonly pressureSensitivity?: boolean;
}

const DEFAULT_OPTIONS: Required<PressureProcessorOptions> = {
  minDistance: 1.5,
  penPressureSmoothing: 0.45,
  velocityPressureSmoothing: 0.3,
  maxVelocityPxPerMs: 2.6,
  minPressure: 0.14,
  maxPressure: 0.96,
  pressureSensitivity: true,
};

export function normalizePointerKind(pointerType: string): PointerKind {
  if (pointerType === 'pen') {
    return 'pen';
  }
  if (pointerType === 'touch') {
    return 'touch';
  }
  return 'mouse';
}

export function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/**
 * Normalizes incoming pointer samples into smooth pressure-modulated stroke points.
 * - Active styluses (`pointerType === 'pen'`) use real hardware pressure smoothed with EMA.
 * - Mice and touch inputs synthesize organic nib pressure from stroke velocity so curves
 *   exhibit natural thick/thin calligraphic variation rather than flat uniform lines.
 */
export class StrokeInputProcessor {
  private readonly opts: Required<PressureProcessorOptions>;
  private points: StrokePoint[] = [];
  private lastRawTime = 0;
  private smoothedPressure = 0.5;
  private smoothedVelocity = 0;
  private pointerKind: PointerKind = 'mouse';

  constructor(options?: PressureProcessorOptions) {
    this.opts = {
      ...DEFAULT_OPTIONS,
      ...options,
    };
  }

  updateOptions(options: PressureProcessorOptions): void {
    Object.assign(this.opts, options);
  }

  start(sample: RawPointerSample): StrokePoint {
    this.pointerKind = normalizePointerKind(sample.pointerType);
    this.lastRawTime = sample.t;
    this.smoothedVelocity = 0;

    const initialPressure = this.resolveInitialPressure(sample.pressure, this.pointerKind);
    this.smoothedPressure = initialPressure;

    const firstPoint: StrokePoint = {
      x: sample.x,
      y: sample.y,
      pressure: initialPressure,
      t: sample.t,
    };

    this.points = [firstPoint];
    return firstPoint;
  }

  push(sample: RawPointerSample): StrokePoint | null {
    const prev = this.points[this.points.length - 1];
    if (!prev) {
      return this.start(sample);
    }

    const dx = sample.x - prev.x;
    const dy = sample.y - prev.y;
    const dist = Math.hypot(dx, dy);

    if (dist < this.opts.minDistance) {
      return null;
    }

    const dt = Math.max(4, sample.t - this.lastRawTime);
    this.lastRawTime = sample.t;

    const instantVelocity = dist / dt;
    this.smoothedVelocity = this.smoothedVelocity * 0.65 + instantVelocity * 0.35;

    let nextPressure: number;
    if (!this.opts.pressureSensitivity) {
      nextPressure = 0.55;
    } else if (this.pointerKind === 'pen' && sample.pressure > 0) {
      const clampedHardware = clamp(
        sample.pressure,
        this.opts.minPressure,
        this.opts.maxPressure,
      );
      const alpha = this.opts.penPressureSmoothing;
      nextPressure = this.smoothedPressure * (1 - alpha) + clampedHardware * alpha;
    } else {
      const target = this.velocityToPressure(this.smoothedVelocity);
      const alpha = this.opts.velocityPressureSmoothing;
      nextPressure = this.smoothedPressure * (1 - alpha) + target * alpha;
    }

    this.smoothedPressure = clamp(
      nextPressure,
      this.opts.minPressure,
      this.opts.maxPressure,
    );

    const point: StrokePoint = {
      x: sample.x,
      y: sample.y,
      pressure: this.smoothedPressure,
      t: sample.t,
    };

    this.points.push(point);
    return point;
  }

  finish(finalSample?: RawPointerSample): readonly StrokePoint[] {
    if (finalSample) {
      const prev = this.points[this.points.length - 1];
      if (prev) {
        const dist = Math.hypot(finalSample.x - prev.x, finalSample.y - prev.y);
        if (dist >= this.opts.minDistance * 0.5) {
          const tailPressure =
            this.pointerKind === 'pen' && finalSample.pressure > 0
              ? clamp(finalSample.pressure, this.opts.minPressure, this.opts.maxPressure)
              : clamp(this.smoothedPressure * 0.85, this.opts.minPressure, this.opts.maxPressure);
          this.points.push({
            x: finalSample.x,
            y: finalSample.y,
            pressure: tailPressure,
            t: finalSample.t,
          });
        }
      }
    }

    return [...this.points];
  }

  getPoints(): readonly StrokePoint[] {
    return this.points;
  }

  /** Clears any in-progress uncommitted trial stroke (e.g. when a second touch finger starts a pinch gesture). */
  reset(): void {
    this.points = [];
    this.lastRawTime = 0;
    this.smoothedVelocity = 0;
    this.smoothedPressure = 0.5;
  }

  private resolveInitialPressure(rawPressure: number, kind: PointerKind): number {
    if (!this.opts.pressureSensitivity) {
      return 0.55;
    }
    if (kind === 'pen' && rawPressure > 0) {
      return clamp(rawPressure, this.opts.minPressure, this.opts.maxPressure);
    }
    // Gentle neutral start for mouse/touch so the initial contact point does not blob.
    return clamp(0.48, this.opts.minPressure, this.opts.maxPressure);
  }

  private velocityToPressure(velocityPxPerMs: number): number {
    const normalizedSpeed = clamp(velocityPxPerMs / this.opts.maxVelocityPxPerMs, 0, 1);
    const minSynthetic = Math.max(this.opts.minPressure, 0.22);
    const maxSynthetic = Math.min(this.opts.maxPressure, 0.84);
    // Slower strokes produce fuller ink; faster strokes taper thinner.
    return maxSynthetic - (maxSynthetic - minSynthetic) * Math.pow(normalizedSpeed, 0.72);
  }
}

export interface CoalescedPointerEventLike {
  readonly clientX: number;
  readonly clientY: number;
  readonly pressure: number;
  readonly pointerType: string;
  readonly timeStamp: number;
  getCoalescedEvents?: () => readonly CoalescedPointerEventLike[];
}

export function extractPointerSamples(
  event: CoalescedPointerEventLike,
  rect: Pick<DOMRect, 'left' | 'top'>,
): RawPointerSample[] {
  const coalesced = event.getCoalescedEvents?.();
  const events = coalesced && coalesced.length > 0 ? coalesced : [event];

  return events.map((item) => ({
    x: item.clientX - rect.left,
    y: item.clientY - rect.top,
    pressure: item.pressure,
    pointerType: item.pointerType,
    t: item.timeStamp,
  }));
}
