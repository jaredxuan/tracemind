import { describe, expect, it } from 'vitest';
import { buildUnifiedScanInstruction } from '../prompts.ts';
import { computeBalancedTier, parseStructuredScanJson } from '../responseParser.ts';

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

    const parsed = parseStructuredScanJson(rawJson, 'gemini', 'stem-solver', 'gemini-3.8-flash');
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
  });
});
