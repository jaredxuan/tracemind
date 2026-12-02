import { describe, expect, it } from 'vitest';
import type { Stroke } from '../../canvas/types.ts';
import { selectTraceForTier } from '../../evaluation/adaptiveController.ts';
import { computeCanvasAnchorContext } from '../../vision/strokeSummary.ts';
import { resolveScanAnchors } from '../anchorSynthesis.ts';
import { convertTraceToCanvasStrokes } from '../commitToCanvas.ts';
import { buildUnifiedScanInstruction } from '../prompts.ts';
import { computeBalancedTier, parseStructuredScanJson, stripJsonCodeFence } from '../responseParser.ts';

describe('3-tier Socratic response parser & prompts', () => {
  it('parses explicit tier and hint fields accurately', () => {
    const rawJson = JSON.stringify({
      diagnosis: '分级诊断成功',
      tracePaths: [
        { d: 'M 100 100 L 140 100', stepLabel: '关键锚点', tier: 1, hint: '想想垂足在哪' },
        { d: 'M 120 50 L 120 90', stepLabel: '辅助趋势', tier: '2', hint: '保持垂直向下' },
        { d: 'M 120 50 L 120 100', stepLabel: '完整辅助线', tier: 3, hint: '过 A 作高线' },
      ],
      traceLabels: [
        { text: 'H?', x: 110, y: 115, stepIndex: 0, tier: 1, hint: '标注点 H' },
        { text: 'AH', x: 135, y: 80, stepIndex: 2, tier: 3 },
      ],
    });

    const parsed = parseStructuredScanJson(rawJson, 'gemini', 'stem-solver', 'gemini-2.5-flash');
    expect(parsed.tracePaths.map((p) => p.tier)).toEqual([1, 2, 3]);
    expect(parsed.tracePaths[0]?.hint).toBe('想想垂足在哪');
    expect(parsed.tracePaths[1]?.hint).toBe('保持垂直向下');
    expect(parsed.traceLabels[0]?.tier).toBe(1);
    expect(parsed.traceLabels[0]?.hint).toBe('标注点 H');
    expect(parsed.traceLabels[1]?.tier).toBe(3);
  });

  it('falls back to uniform 1/2/3 tier distribution when small models omit tier field', () => {
    expect(computeBalancedTier(0, 1)).toBe(1);
    expect([0, 1].map((i) => computeBalancedTier(i, 2))).toEqual([1, 3]);
    expect([0, 1, 2].map((i) => computeBalancedTier(i, 3))).toEqual([1, 2, 3]);
    expect([0, 1, 2, 3, 4].map((i) => computeBalancedTier(i, 5))).toEqual([1, 1, 2, 2, 3]);

    const legacyJson = JSON.stringify({
      diagnosis: '遗留小模型未返回 tier 字段',
      tracePaths: [
        { d: 'M 10 10 L 50 10', stepLabel: 'S1' },
        { d: 'M 50 10 L 50 50', stepLabel: 'S2' },
        { d: 'M 50 50 L 90 50', stepLabel: 'S3' },
        { d: 'M 90 50 L 90 90', stepLabel: 'S4' },
        { d: 'M 10 10 L 90 90', stepLabel: 'S5' },
      ],
      traceLabels: [
        { text: '标签A', x: 20, y: 20, stepIndex: 0 },
        { text: '标签B', x: 55, y: 35, stepIndex: 2 },
        { text: '总结C', x: 100, y: 100, stepIndex: 10 },
      ],
    });

    const parsed = parseStructuredScanJson(legacyJson, 'deepseek', 'qa-annotate', 'deepseek-chat');
    expect(parsed.tracePaths.map((p) => p.tier)).toEqual([1, 1, 2, 2, 3]);
    // Step-linked labels inherit their step's assigned tier cleanly
    expect(parsed.traceLabels[0]?.tier).toBe(1);
    expect(parsed.traceLabels[1]?.tier).toBe(2);
    // Tail label beyond paths gets balanced assignment without crash
    expect(parsed.traceLabels[2]?.tier).toBe(1);
    expect(parsed.traceLabels[2]?.stepIndex).toBe(5);
  });

  it('recovers gracefully from invalid/out-of-range tier values without failing parse', () => {
    const noisyJson = JSON.stringify({
      diagnosis: '异常 tier 兜底',
      tracePaths: [
        { d: 'M 10 20 L 60 20', stepLabel: 'p1', tier: 99 },
        { d: 'M 60 20 L 60 80', stepLabel: 'p2', tier: 'unknown' },
        { d: 'M 60 80 L 10 20', stepLabel: 'p3', tier: 0 },
      ],
      traceLabels: [],
    });

    const parsed = parseStructuredScanJson(noisyJson, 'openai', 'art-redline', 'gpt-4o');
    expect(parsed.tracePaths.map((p) => p.tier)).toEqual([1, 2, 3]);
  });

  it('injects Socratic 3-tier scaffolding instructions only when guidanceMode is socratic', () => {
    const standardPrompt = buildUnifiedScanInstruction({
      mode: 'stem-solver',
      width: 1280,
      height: 720,
      isVisionInput: true,
      guidanceMode: 'standard',
    });
    expect(standardPrompt).not.toContain('SOCRATIC 3-TIER SCAFFOLDING PROTOCOL');

    const socraticPrompt = buildUnifiedScanInstruction({
      mode: 'stem-solver',
      width: 1280,
      height: 720,
      isVisionInput: true,
      guidanceMode: 'socratic',
    });
    expect(socraticPrompt).toContain('SOCRATIC 3-TIER SCAFFOLDING PROTOCOL');
    expect(socraticPrompt).toContain('"tier" (1 -> 2 -> 3)');
    expect(socraticPrompt).toContain('traceAnchors');
  });

  it('parses anchor-first JSON responses even when tracePaths is empty and rescales [0..1] coords', () => {
    const anchorOnlyJson = JSON.stringify({
      diagnosis: '识别到核心结构与重点区域',
      traceAnchors: [
        {
          number: 1,
          x: 0.25,
          y: 0.5,
          radius: 42,
          title: '定位果蒂凹陷处',
          detail: '注意此处明暗交界线的弧度转折与受光角度。',
          stepIndex: 0,
        },
        {
          number: 2,
          x: 0.75,
          y: 0.5,
          radius: 48,
          title: '观察反光面边缘',
          detail: '右侧轮廓明暗交界需保持柔和过渡。',
          stepIndex: 1,
        },
      ],
      tracePaths: [],
      traceLabels: [],
    });

    const parsed = parseStructuredScanJson(anchorOnlyJson, 'gemini', 'qa-annotate', 'gemini-2.5-flash', undefined, {
      canvasWidth: 1000,
      canvasHeight: 600,
    });
    expect(parsed.tracePaths).toHaveLength(0);
    expect(parsed.traceAnchors).toHaveLength(2);
    expect(parsed.traceAnchors?.[0]?.x).toBe(250);
    expect(parsed.traceAnchors?.[0]?.y).toBe(300);
    expect(parsed.traceAnchors?.[1]?.x).toBe(750);
    expect(parsed.traceAnchors?.[0]?.tier).toBe(1);
    expect(parsed.traceAnchors?.[1]?.tier).toBe(3);

    // Synthesize anchors gracefully from legacy tracePaths when omitted
    const synth = resolveScanAnchors({
      provider: 'deepseek',
      mode: 'stem-solver',
      model: 'deepseek-chat',
      diagnosis: '遗留几何解析',
      tracePaths: [{ id: 'p1', d: 'M 100 100 L 300 100', stepLabel: '作辅助线' }],
      traceLabels: [],
    });
    expect(synth).toHaveLength(1);
    expect(synth[0]?.x).toBe(200);
    expect(synth[0]?.y).toBe(100);
    expect(synth[0]?.number).toBe(1);
  });

  it('preserves authentic A1 pixel coordinates without blowing them up while still rescaling corroborated [0..100] percentages', () => {
    const a1Json = JSON.stringify({
      diagnosis: '在 A1 区域定位左上角线段顶点',
      traceAnchors: [
        {
          number: 1,
          x: 55,
          y: 42,
          radius: 28,
          title: 'A1 顶点',
          detail: '检查左上角闭合处',
          stepIndex: 0,
        },
      ],
      tracePaths: [{ d: 'M 20 20 L 90 65', stepLabel: 'A1 连线' }],
      traceLabels: [{ text: 'P1', x: 55, y: 38, color: '#0284c7', fontSize: 16, stepIndex: 0 }],
    });

    const a1Parsed = parseStructuredScanJson(
      a1Json,
      'gemini',
      'stem-solver',
      'gemini-2.5-flash',
      undefined,
      {
        canvasWidth: 1280,
        canvasHeight: 720,
        contentBounds: { minX: 15, minY: 15, maxX: 95, maxY: 68 },
      },
    );
    expect(a1Parsed.traceAnchors?.[0]?.x).toBe(55);
    expect(a1Parsed.traceAnchors?.[0]?.y).toBe(42);
    expect(a1Parsed.tracePaths[0]?.d).toBe('M 20 20 L 90 65');
    expect(a1Parsed.traceLabels[0]?.x).toBe(55);

    // Even without contentBounds or grid cell labels, uncorroborated small corner coords remain pixels
    const cornerWithoutBounds = parseStructuredScanJson(
      JSON.stringify({
        diagnosis: '标出线段端点',
        tracePaths: [{ d: 'M 20 20 L 90 65', stepLabel: '连线' }],
        traceLabels: [],
      }),
      'gemini',
      'stem-solver',
      'gemini-2.5-flash',
      undefined,
      { canvasWidth: 1280, canvasHeight: 720 },
    );
    expect(cornerWithoutBounds.tracePaths[0]?.d).toBe('M 20 20 L 90 65');

    // Corroborated percentage [0..100] coordinates (mentions E5 / centered contentBounds) still rescale properly
    const percentJson = JSON.stringify({
      diagnosis: '重点查看 E5 区域中心结构',
      traceAnchors: [
        {
          number: 1,
          x: 50,
          y: 50,
          radius: 36,
          title: '中心焦点',
          detail: 'E5 位置关键节点',
          stepIndex: 0,
        },
      ],
      tracePaths: [],
      traceLabels: [],
    });

    const percentParsed = parseStructuredScanJson(
      percentJson,
      'openai',
      'qa-annotate',
      'gpt-4o',
      undefined,
      {
        canvasWidth: 1000,
        canvasHeight: 600,
      },
    );
    expect(percentParsed.traceAnchors?.[0]?.x).toBe(500);
    expect(percentParsed.traceAnchors?.[0]?.y).toBe(300);

    // Preserves SVG elliptical arc rotation/flags during [0..1] normalization rescaling
    const arcNormalizedJson = JSON.stringify({
      diagnosis: '弧线轮廓对齐',
      tracePaths: [{ d: 'M 0.2 0.2 A 0.3 0.2 0 0 1 0.8 0.5', stepLabel: '弧线引导' }],
      traceLabels: [],
    });
    const arcParsed = parseStructuredScanJson(
      arcNormalizedJson,
      'gemini',
      'art-redline',
      'gemini-2.5-flash',
      undefined,
      { canvasWidth: 1000, canvasHeight: 600 },
    );
    expect(arcParsed.tracePaths[0]?.d).toBe('M 200 120 A 300 120 0 0 1 800 300');
  });

  it('orders traceAnchors in Socratic prompt, auto-tiers untiered anchors, and blocks Tier 2/3 commit spoilers', () => {
    const socraticPrompt = buildUnifiedScanInstruction({
      mode: 'stem-solver',
      width: 1280,
      height: 720,
      isVisionInput: true,
      guidanceMode: 'socratic',
    });
    expect(socraticPrompt).toContain('"traceAnchors", "tracePaths", and "traceLabels"');

    // Untiered anchor-only response gets smoothly partitioned across tiers 1 -> 2 -> 3
    const untieredAnchorsJson = JSON.stringify({
      diagnosis: '自动为纯锚点补齐苏格拉底分层',
      traceAnchors: [
        { number: 1, x: 300, y: 300, radius: 36, title: '关键顶点', detail: '观察角 B', stepIndex: 0 },
        { number: 2, x: 450, y: 300, radius: 36, title: '高线方向', detail: '引垂线方向', stepIndex: 1 },
        { number: 3, x: 450, y: 420, radius: 36, title: '最终高度', detail: '得出 AH = 6', stepIndex: 2 },
      ],
      tracePaths: [],
      traceLabels: [],
    });

    const parsedAnchors = parseStructuredScanJson(
      untieredAnchorsJson,
      'gemini',
      'stem-solver',
      'gemini-2.5-flash',
      undefined,
      { canvasWidth: 1280, canvasHeight: 720 },
    );
    expect(parsedAnchors.traceAnchors?.map((a) => a.tier)).toEqual([1, 2, 3]);

    // Committing strictly from Tier 1 slice must NOT leak Tier 2 or Tier 3 anchors onto canvas
    const tier1Slice = selectTraceForTier(
      parsedAnchors.tracePaths,
      parsedAnchors.traceLabels,
      1,
      'socratic',
      parsedAnchors.traceAnchors ?? [],
    );
    const tier1Notes = convertTraceToCanvasStrokes({
      pageId: 'p-socratic',
      tracePaths: tier1Slice.visiblePaths,
      traceLabels: tier1Slice.visibleLabels,
      traceAnchors: tier1Slice.visibleAnchors,
      snapshotWidth: 1280,
      snapshotHeight: 720,
      viewportWidth: 1280,
      viewportHeight: 720,
      preserveCoordinateScale: true,
      defaultColor: '#0284c7',
    });
    const noteTexts = tier1Notes.map((s) => s.textAnnotation?.text ?? '');
    expect(noteTexts).toEqual(['① 关键顶点']);
    expect(noteTexts.join(' ')).not.toContain('高线方向');
    expect(noteTexts.join(' ')).not.toContain('最终高度');
  });

  it('computes landmark anchors and rescales hallucinated [0..1] and corroborated [0..100] SVG coordinates', () => {
    const sampleStrokes: Stroke[] = [
      {
        id: 'anchor-s1',
        pageId: 'p-1',
        points: [
          { x: 320, y: 180, pressure: 0.5, t: 0 },
          { x: 640, y: 360, pressure: 0.5, t: 16 },
        ],
        style: { tool: 'pen', color: '#18181b', size: 3, opacity: 1 },
        bbox: { minX: 320, minY: 180, maxX: 640, maxY: 360 },
        createdAt: 1000,
      },
    ];
    const anchorCtx = computeCanvasAnchorContext(sampleStrokes, 1280, 720);
    expect(anchorCtx).toContain('x=320..640');
    expect(anchorCtx).toContain('Center=(480,270)');
    expect(anchorCtx).toContain('Occupied Cells: C3,F6');

    const rescaledOne = parseStructuredScanJson(
      JSON.stringify({
        diagnosis: '补全连接中点辅助线',
        tracePaths: [{ id: 'p1', stepIndex: 0, tier: 1, d: 'M 0.25 0.25 L 0.50 0.75' }],
        traceLabels: [{ text: '中点', x: 0.5, y: 0.5, stepIndex: 0 }],
      }),
      'gemini',
      'stem-solver',
      'gemini-2.5-flash',
      'Gemini',
      { canvasWidth: 1280, canvasHeight: 720 },
    );
    expect(rescaledOne.tracePaths[0]?.d).toContain('320 180');
    expect(rescaledOne.tracePaths[0]?.d).toContain('640 540');

    const rescaledPct = parseStructuredScanJson(
      JSON.stringify({
        diagnosis: '百分比坐标缩放验证',
        tracePaths: [{ id: 'p1', stepIndex: 0, d: 'M 25 25 L 50 50' }],
        traceLabels: [{ text: '中心', x: 50, y: 50, stepIndex: 0 }],
      }),
      'openai-custom-1',
      'stem-solver',
      'gpt-4o',
      'Custom',
      { canvasWidth: 1280, canvasHeight: 720 },
    );
    expect(rescaledPct.tracePaths[0]?.d).toContain('320 180');
    expect(rescaledPct.tracePaths[0]?.d).toContain('640 360');
  });

  it('permits empty overlay arrays when allowEmptyOverlays is set for conversational follow-ups', () => {
    const emptyFollowUpJson = JSON.stringify({
      diagnosis: '因为过顶点 $A$ 作底边 $BC$ 的高，定义上满足 $AH \\perp BC$。',
      traceAnchors: [],
      tracePaths: [],
      traceLabels: [],
    });

    expect(() =>
      parseStructuredScanJson(emptyFollowUpJson, 'gemini', 'stem-solver', 'gemini-2.5-flash'),
    ).toThrow();

    const parsed = parseStructuredScanJson(
      emptyFollowUpJson,
      'gemini',
      'stem-solver',
      'gemini-2.5-flash',
      'Gemini',
      { allowEmptyOverlays: true },
    );
    expect(parsed.diagnosis).toContain('AH \\perp BC');
    expect(parsed.traceAnchors).toEqual([]);
    expect(parsed.tracePaths).toEqual([]);
    expect(parsed.traceLabels).toEqual([]);
  });

  it('extracts outermost balanced JSON objects from noisy VLM prose, think blocks, and embedded LaTeX braces', () => {
    const noisyRaw = [
      '<think>先在脑内梳理一下 {辅助草稿} 和面积比。</think>',
      '好的，我来帮你分析这道几何题（参考坐标范围 {100..900}）：',
      '',
      '```json',
      JSON.stringify({
        diagnosis: '过点 $A$ 作高线，由面积公式 $S = \\frac{1}{2} BC \\cdot AH$ 得 $AH = 6$。',
        traceAnchors: [
          {
            number: 1,
            x: 420,
            y: 360,
            radius: 38,
            title: '高线垂足 H',
            detail: '满足 $AH = \\frac{6\\sqrt{2}}{\\sqrt{2}} = 6$',
            stepIndex: 0,
          },
        ],
        tracePaths: [],
        traceLabels: [],
      }),
      '```',
      '',
      '希望上述解答对你有帮助，欢迎继续追问！',
    ].join('\n');

    const extracted = stripJsonCodeFence(noisyRaw);
    expect(extracted.startsWith('{')).toBe(true);
    expect(extracted.endsWith('}')).toBe(true);

    const parsed = parseStructuredScanJson(noisyRaw, 'qwen', 'stem-solver', 'qwen-vl-max');
    expect(parsed.diagnosis).toContain('\\frac{1}{2}');
    expect(parsed.traceAnchors?.[0]?.detail).toContain('\\frac{6\\sqrt{2}}{\\sqrt{2}}');

    // Bare prose-wrapped JSON without code fences + escaped quotes & braces inside strings
    const bareNoisy =
      '分析结果如下： {"diagnosis":"提示 \\"关键边\\"：$x^{2} + y_{1} = r^{2}$","traceAnchors":[{"number":1,"x":240,"y":180,"title":"圆心","detail":"半径 $r^{2}$","stepIndex":0}],"tracePaths":[],"traceLabels":[]} 以上请查收。';
    const bareParsed = parseStructuredScanJson(bareNoisy, 'openai', 'stem-solver', 'gpt-4o');
    expect(bareParsed.diagnosis).toContain('r^{2}');
    expect(bareParsed.traceAnchors?.[0]?.title).toBe('圆心');
  });
});
