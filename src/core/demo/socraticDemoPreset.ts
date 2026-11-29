import type { AiScanResult } from '../ai/types.ts';
import type { PaperBackground, Stroke, StrokePoint } from '../canvas/types.ts';
import {
  TELEMETRY_ERASE_UNDO_WINDOW_MS,
  type CognitiveProcessSnapshot,
} from '../telemetry/processTracker.ts';
import { mapPointToGridCell } from '../vision/strokeSummary.ts';

export interface SocraticDemoScenario {
  readonly id: string;
  readonly pageTitle: string;
  readonly paperBackground: PaperBackground;
  readonly userPrompt: string;
  readonly width: number;
  readonly height: number;
  readonly baselineStrokes: readonly Stroke[];
  readonly telemetrySnapshot: CognitiveProcessSnapshot;
  readonly scanResult: AiScanResult;
  readonly anchorHintSummary: string;
}

function buildHandDrawnSegmentPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  tStart: number,
  steps = 18,
  wobbleAmp = 0.9,
): StrokePoint[] {
  const points: StrokePoint[] = [];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;

  for (let i = 0; i <= steps; i += 1) {
    const ratio = i / steps;
    const envelope = Math.sin(ratio * Math.PI);
    const wave = Math.sin(ratio * Math.PI * 2.5) * wobbleAmp * envelope;
    const pressure = Number((0.46 + 0.14 * envelope).toFixed(3));
    points.push({
      x: Number((x1 + dx * ratio + nx * wave).toFixed(1)),
      y: Number((y1 + dy * ratio + ny * wave).toFixed(1)),
      pressure,
      t: Math.round(tStart + ratio * 380),
    });
  }
  return points;
}

function computeBBox(points: readonly StrokePoint[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return { minX, minY, maxX, maxY };
}

function makeTextStroke(
  id: string,
  pageId: string,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  color: string,
  createdAt: number,
): Stroke {
  const halfW = Math.max(18, text.length * fontSize * 0.45);
  const halfH = Math.max(14, fontSize * 0.65);
  return {
    id,
    pageId,
    points: [],
    style: { tool: 'pen', color, size: 2.5, opacity: 1 },
    bbox: {
      minX: x - halfW,
      minY: y - halfH,
      maxX: x + halfW,
      maxY: y + halfH,
    },
    createdAt,
    textAnnotation: { text, x, y, fontSize, color },
  };
}

/**
 * Generates a coordinate-consistent, API-key-free interactive demo preset:
 * a classic △ABC geometry auxiliary-line problem (`∠B = 45°`, `AB = 6√2`, construct
 * altitude `AH ⊥ BC`), paired with realistic 4D friction telemetry and 3-tier
 * Socratic progressive scaffolding.
 */
export function buildSocraticDemoPreset(
  pageId: string,
  canvasWidth = 1280,
  canvasHeight = 720,
  now = Date.now(),
): SocraticDemoScenario {
  const width = Math.max(720, Math.round(canvasWidth));
  const height = Math.max(480, Math.round(canvasHeight));

  // Responsive geometry centered safely above floating prompt bar
  const Ay = Math.round(height * 0.25);
  const Hy = Math.round(height * 0.56);
  const triHeight = Math.max(140, Hy - Ay);
  const Ax = Math.round(width * 0.44);
  const Bx = Math.max(Math.round(width * 0.14), Ax - triHeight);
  const By = Hy;
  const Cx = Math.min(Math.round(width * 0.84), Ax + Math.round(triHeight * 1.42));
  const Cy = Hy;

  const baseTime = now - Math.min(8_000, Math.round(TELEMETRY_ERASE_UNDO_WINDOW_MS * 0.35));

  const abPoints = buildHandDrawnSegmentPoints(Bx, By, Ax, Ay, baseTime - 4000, 20, 1.1);
  const bcPoints = buildHandDrawnSegmentPoints(Bx, By, Cx, Cy, baseTime - 3200, 24, 0.9);
  const acPoints = buildHandDrawnSegmentPoints(Ax, Ay, Cx, Cy, baseTime - 2400, 22, 1.1);

  // Small 45° angle arc inside ∠B
  const arcRadius = Math.min(48, Math.round(triHeight * 0.22));
  const arcPoints: StrokePoint[] = [];
  for (let i = 0; i <= 10; i += 1) {
    const theta = (-i / 10) * (Math.PI / 4);
    arcPoints.push({
      x: Number((Bx + arcRadius * Math.cos(theta)).toFixed(1)),
      y: Number((By + arcRadius * Math.sin(theta)).toFixed(1)),
      pressure: 0.45,
      t: baseTime - 1600 + i * 24,
    });
  }

  const baselineStrokes: Stroke[] = [
    {
      id: `${pageId}-demo-ab`,
      pageId,
      points: abPoints,
      style: { tool: 'pen', color: '#18181b', size: 3.4, opacity: 1 },
      bbox: computeBBox(abPoints),
      createdAt: baseTime - 4000,
    },
    {
      id: `${pageId}-demo-bc`,
      pageId,
      points: bcPoints,
      style: { tool: 'pen', color: '#18181b', size: 3.4, opacity: 1 },
      bbox: computeBBox(bcPoints),
      createdAt: baseTime - 3200,
    },
    {
      id: `${pageId}-demo-ac`,
      pageId,
      points: acPoints,
      style: { tool: 'pen', color: '#18181b', size: 3.4, opacity: 1 },
      bbox: computeBBox(acPoints),
      createdAt: baseTime - 2400,
    },
    {
      id: `${pageId}-demo-angle-arc`,
      pageId,
      points: arcPoints,
      style: { tool: 'pen', color: '#0284c7', size: 2.2, opacity: 0.95 },
      bbox: computeBBox(arcPoints),
      createdAt: baseTime - 1600,
    },
    makeTextStroke(
      `${pageId}-demo-title`,
      pageId,
      '例题：△ABC 中，∠B = 45°，AB = 6√2，试构作辅助线求高 AH',
      Math.round(width * 0.5),
      Math.max(88, Ay - 58),
      19,
      '#18181b',
      baseTime - 1400,
    ),
    makeTextStroke(
      `${pageId}-demo-lbl-a`,
      pageId,
      'A',
      Ax,
      Ay - 22,
      20,
      '#18181b',
      baseTime - 1200,
    ),
    makeTextStroke(
      `${pageId}-demo-lbl-b`,
      pageId,
      'B',
      Bx - 20,
      By + 14,
      20,
      '#18181b',
      baseTime - 1100,
    ),
    makeTextStroke(
      `${pageId}-demo-lbl-c`,
      pageId,
      'C',
      Cx + 22,
      Cy + 14,
      20,
      '#18181b',
      baseTime - 1000,
    ),
    makeTextStroke(
      `${pageId}-demo-lbl-deg`,
      pageId,
      '45°',
      Bx + arcRadius + 22,
      By - 16,
      16,
      '#0284c7',
      baseTime - 900,
    ),
    makeTextStroke(
      `${pageId}-demo-lbl-len`,
      pageId,
      '6√2',
      Math.round((Ax + Bx) * 0.5) - 28,
      Math.round((Ay + By) * 0.5) - 10,
      16,
      '#18181b',
      baseTime - 800,
    ),
  ];

  // Align simulated 4D cognitive friction hotzones exactly with grid cells around vertex A -> H
  const footCell = mapPointToGridCell(Ax, Hy, width, height);
  const midAltitudeCell = mapPointToGridCell(Ax, Math.round((Ay + Hy) * 0.56), width, height);
  const abMidCell = mapPointToGridCell(
    Math.round((Ax + Bx) * 0.55),
    Math.round((Ay + By) * 0.58),
    width,
    height,
  );

  const telemetrySnapshot: CognitiveProcessSnapshot = {
    frictionEvents: [
      { cell: footCell, kind: 'erase', timestamp: now - 9_200 },
      { cell: footCell, kind: 'erase', timestamp: now - 6_500 },
      { cell: footCell, kind: 'undo', timestamp: now - 3_800 },
      { cell: midAltitudeCell, kind: 'erase', timestamp: now - 5_100 },
    ],
    pauseEvents: [{ cell: abMidCell, durationMs: 4_600, timestamp: now - 4_600 }],
    kinematicAnomalies: [
      {
        cell: midAltitudeCell,
        reason: 'speed-jitter',
        severity: 0.82,
        timestamp: now - 2_900,
      },
    ],
    recentFocusHistory: [
      { cells: [abMidCell], kind: 'stroke', timestamp: now - 7_000 },
      { cells: [midAltitudeCell], kind: 'erase', timestamp: now - 5_100 },
      { cells: [footCell], kind: 'undo', timestamp: now - 3_800 },
    ],
    lastStrokeEndedAt: now - 2_900,
  };

  // Tier 1: Anchor clue zone near A and projection spot on BC (small open circle / target tick)
  const r = 13;
  const anchorRingPath = [
    `M ${Ax} ${Hy - r}`,
    `Q ${Ax + r} ${Hy - r} ${Ax + r} ${Hy}`,
    `Q ${Ax + r} ${Hy + r} ${Ax} ${Hy + r}`,
    `Q ${Ax - r} ${Hy + r} ${Ax - r} ${Hy}`,
    `Q ${Ax - r} ${Hy - r} ${Ax} ${Hy - r}`,
  ].join(' ');

  // Tier 2: Direction skeleton guide (84% descent toward H without closing the final solution)
  const midGuideY = Math.round(Ay + triHeight * 0.84);
  const tier2DirectionPath = `M ${Ax} ${Ay + 6} L ${Ax} ${midGuideY}`;

  // Tier 3: Full clean altitude AH + perpendicular right-angle corner at H
  const tier3FullAltitudePath = `M ${Ax} ${Ay} L ${Ax} ${Hy}`;
  const sq = 16;
  const tier3RightAnglePath = `M ${Ax} ${Hy - sq} L ${Ax + sq} ${Hy - sq} L ${Ax + sq} ${Hy}`;

  const anchorHint =
    `留意涂改热区 ${footCell}：题中给出了 ∠B = 45°，怎样一条辅助线能把斜边 AB = 6√2 放进等腰直角三角形中？`;

  const scanResult: AiScanResult = {
    provider: 'demo',
    providerLabel: 'v1.1 离线演示引擎',
    mode: 'stem-solver',
    model: 'socratic-3tier-demo',
    diagnosis:
      `捕捉到你在 ${footCell} 反复擦除并停顿 4.6s。已开启「3 层苏格拉底渐进脚手架」：先给出破题落脚点（Tier 1），请尝试自己在画布上从 A 向下落笔推导；若思路契合系统会克制不剧透，若连续偏离或再次涂改则自动解锁下一层！`,
    tracePaths: [
      {
        id: 'demo-tier1-anchor',
        d: anchorRingPath,
        stepLabel: 'Tier 1 破题锚点：BC 边目标投影位置 H',
        color: '#0d9488',
        tier: 1,
        hint: anchorHint,
      },
      {
        id: 'demo-tier2-direction',
        d: tier2DirectionPath,
        stepLabel: 'Tier 2 方向骨架：从顶点 A 竖直向下构造垂线趋势',
        color: '#0284c7',
        tier: 2,
        hint: '沿竖直方向向下作垂线交 BC 于 H，想一想 △ABH 中的 AH 与 BH 有何比例关系？',
      },
      {
        id: 'demo-tier3-altitude',
        d: tier3FullAltitudePath,
        stepLabel: 'Tier 3 完整精解：过 A 作 AH ⊥ BC 于 H',
        color: '#4f46e5',
        tier: 3,
        hint: '过 A 作 AH ⊥ BC 构造等腰直角 △ABH，可得 AH = BH = AB / √2 = 6√2 / √2 = 6。',
      },
      {
        id: 'demo-tier3-right-angle',
        d: tier3RightAnglePath,
        stepLabel: 'Tier 3 直角符号标注（AH ⊥ BC）',
        color: '#4f46e5',
        tier: 3,
        hint: '标注 Rt∠AHC，即可在对称与勾股计算中直接复用高 AH = 6。',
      },
    ],
    traceLabels: [
      {
        id: 'demo-lbl-tier1',
        text: '思考：过 A 向此处落线？',
        x: Ax + 96,
        y: Hy - 22,
        color: '#0d9488',
        fontSize: 16,
        stepIndex: 0,
        tier: 1,
        hint: anchorHint,
      },
      {
        id: 'demo-lbl-tier2',
        text: '构成 45° 等腰直角？',
        x: Ax + 98,
        y: Math.round((Ay + Hy) * 0.45),
        color: '#0284c7',
        fontSize: 16,
        stepIndex: 1,
        tier: 2,
      },
      {
        id: 'demo-lbl-tier3-h',
        text: 'H (AH⊥BC)',
        x: Ax - 8,
        y: Hy + 24,
        color: '#4f46e5',
        fontSize: 17,
        stepIndex: 2,
        tier: 3,
      },
      {
        id: 'demo-lbl-tier3-ans',
        text: 'AH = AB / √2 = 6',
        x: Ax + 104,
        y: Math.round((Ay + Hy) * 0.62),
        color: '#4f46e5',
        fontSize: 17,
        stepIndex: 3,
        tier: 3,
      },
    ],
  };

  return {
    id: 'geometry-altitude-45deg',
    pageTitle: 'v1.1 演示 · 几何辅助线',
    paperBackground: 'dots',
    userPrompt: '已知 △ABC 中 ∠B = 45°，AB = 6√2，求如何作辅助线得出顶点 A 到 BC 的高',
    width,
    height,
    baselineStrokes,
    telemetrySnapshot,
    scanResult,
    anchorHintSummary: anchorHint,
  };
}
