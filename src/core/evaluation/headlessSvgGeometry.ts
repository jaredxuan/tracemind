import type { Point } from '../canvas/types.ts';
import type { SvgGeometryLike } from './traceScorer.ts';

/**
 * Pure TypeScript SVG path polyline sampler used automatically when running in
 * headless environments (`typeof document === 'undefined'`, e.g. Vitest unit tests),
 * while browser execution uses native SVGGeometryElement via `traceScorer.ts`.
 */
export function createHeadlessSvgGeometry(d: string): SvgGeometryLike | null {
  if (typeof document !== 'undefined') {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    el.setAttribute('d', d);
    return el;
  }

  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  if (!tokens || tokens.length === 0) {
    return null;
  }

  const polyline: Point[] = [];
  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;

  const nextNum = (): number => {
    const raw = tokens[idx];
    idx += 1;
    return raw !== undefined ? Number(raw) : NaN;
  };

  while (idx < tokens.length) {
    const tk = tokens[idx]!;
    if (/^[a-zA-Z]$/.test(tk)) {
      cmd = tk;
      idx += 1;
      if (cmd === 'Z' || cmd === 'z') {
        cx = startX;
        cy = startY;
        polyline.push({ x: cx, y: cy });
        continue;
      }
    }

    if (!cmd) {
      break;
    }

    switch (cmd) {
      case 'M': {
        const x = nextNum();
        const y = nextNum();
        if (!Number.isFinite(x) || !Number.isFinite(y)) break;
        cx = x;
        cy = y;
        startX = x;
        startY = y;
        polyline.push({ x: cx, y: cy });
        cmd = 'L';
        break;
      }
      case 'm': {
        const dx = nextNum();
        const dy = nextNum();
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) break;
        cx += dx;
        cy += dy;
        startX = cx;
        startY = cy;
        polyline.push({ x: cx, y: cy });
        cmd = 'l';
        break;
      }
      case 'L': {
        const x = nextNum();
        const y = nextNum();
        if (!Number.isFinite(x) || !Number.isFinite(y)) break;
        cx = x;
        cy = y;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'l': {
        const dx = nextNum();
        const dy = nextNum();
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) break;
        cx += dx;
        cy += dy;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'H': {
        const x = nextNum();
        if (!Number.isFinite(x)) break;
        cx = x;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'h': {
        const dx = nextNum();
        if (!Number.isFinite(dx)) break;
        cx += dx;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'V': {
        const y = nextNum();
        if (!Number.isFinite(y)) break;
        cy = y;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'v': {
        const dy = nextNum();
        if (!Number.isFinite(dy)) break;
        cy += dy;
        polyline.push({ x: cx, y: cy });
        break;
      }
      case 'Q':
      case 'q': {
        const isRel = cmd === 'q';
        const qx = nextNum() + (isRel ? cx : 0);
        const qy = nextNum() + (isRel ? cy : 0);
        const x = nextNum() + (isRel ? cx : 0);
        const y = nextNum() + (isRel ? cy : 0);
        if ([qx, qy, x, y].some((v) => !Number.isFinite(v))) break;
        const p0x = cx;
        const p0y = cy;
        for (let s = 1; s <= 12; s += 1) {
          const t = s / 12;
          const inv = 1 - t;
          polyline.push({
            x: inv * inv * p0x + 2 * inv * t * qx + t * t * x,
            y: inv * inv * p0y + 2 * inv * t * qy + t * t * y,
          });
        }
        cx = x;
        cy = y;
        break;
      }
      case 'C':
      case 'c': {
        const isRel = cmd === 'c';
        const c1x = nextNum() + (isRel ? cx : 0);
        const c1y = nextNum() + (isRel ? cy : 0);
        const c2x = nextNum() + (isRel ? cx : 0);
        const c2y = nextNum() + (isRel ? cy : 0);
        const x = nextNum() + (isRel ? cx : 0);
        const y = nextNum() + (isRel ? cy : 0);
        if ([c1x, c1y, c2x, c2y, x, y].some((v) => !Number.isFinite(v))) break;
        const p0x = cx;
        const p0y = cy;
        for (let s = 1; s <= 16; s += 1) {
          const t = s / 16;
          const inv = 1 - t;
          polyline.push({
            x:
              inv * inv * inv * p0x +
              3 * inv * inv * t * c1x +
              3 * inv * t * t * c2x +
              t * t * t * x,
            y:
              inv * inv * inv * p0y +
              3 * inv * inv * t * c1y +
              3 * inv * t * t * c2y +
              t * t * t * y,
          });
        }
        cx = x;
        cy = y;
        break;
      }
      default: {
        idx += 1;
        break;
      }
    }
  }

  if (polyline.length < 2) {
    return null;
  }

  const cumulativeLengths: number[] = [0];
  let total = 0;
  for (let i = 1; i < polyline.length; i += 1) {
    total += Math.hypot(polyline[i]!.x - polyline[i - 1]!.x, polyline[i]!.y - polyline[i - 1]!.y);
    cumulativeLengths.push(total);
  }
  if (total <= 0) {
    return null;
  }

  return {
    getTotalLength: () => total,
    getPointAtLength: (distance: number) => {
      const clamped = Math.max(0, Math.min(total, distance));
      for (let i = 1; i < polyline.length; i += 1) {
        const prevLen = cumulativeLengths[i - 1]!;
        const nextLen = cumulativeLengths[i]!;
        if (clamped <= nextLen || i === polyline.length - 1) {
          const segLen = nextLen - prevLen;
          if (segLen <= 1e-6) {
            return polyline[i]!;
          }
          const t = (clamped - prevLen) / segLen;
          return {
            x: polyline[i - 1]!.x + (polyline[i]!.x - polyline[i - 1]!.x) * t,
            y: polyline[i - 1]!.y + (polyline[i]!.y - polyline[i - 1]!.y) * t,
          };
        }
      }
      return polyline[polyline.length - 1]!;
    },
  };
}
