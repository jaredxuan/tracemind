import { describe, expect, it } from 'vitest';
import {
  buildFollowUpContextPayload,
  buildNormalizedConversationHistory,
  formatAnchorsDigest,
  formatCircledStepNumber,
  trimFollowUpHistory,
} from '../followUpContext.ts';
import type { TraceAnchorItem, TraceFollowUpTurn } from '../types.ts';

function makeAnchor(number: number, title: string): TraceAnchorItem {
  return {
    id: `anc-${number}`,
    number,
    x: number * 120,
    y: number * 90,
    radius: 36,
    title,
    detail: `详细推导步骤 ${number}`,
    stepIndex: number - 1,
    tier: 1,
  };
}

describe('followUpContext multi-turn builders', () => {
  it('trims conversation history cleanly to the latest maxRounds without leading orphan assistant turns', () => {
    const turns: TraceFollowUpTurn[] = [];
    for (let i = 1; i <= 8; i += 1) {
      turns.push({
        id: `u-${i}`,
        role: 'user',
        text: `第 ${i} 轮追问`,
        createdAt: i * 100,
      });
      turns.push({
        id: `a-${i}`,
        role: 'assistant',
        text: `第 ${i} 轮回答`,
        createdAt: i * 100 + 1,
      });
    }

    const trimmed = trimFollowUpHistory(turns, 5);
    expect(trimmed).toHaveLength(10);
    expect(trimmed[0]?.role).toBe('user');
    expect(trimmed[0]?.text).toBe('第 4 轮追问');
    expect(trimmed[trimmed.length - 1]?.text).toBe('第 8 轮回答');

    // Drop orphan leading assistant message when slice cuts mid-pair
    const slicedOdd = trimFollowUpHistory(turns.slice(1), 6);
    expect(slicedOdd[0]?.role).toBe('user');
  });

  it('builds structured anchor digest and strictly alternating conversation turns', () => {
    const anchors = [makeAnchor(1, '锁定垂足 H'), makeAnchor(2, '构建等腰直角三角形')];
    const digest = formatAnchorsDigest(anchors);
    expect(digest).toContain('① 锁定垂足 H');
    expect(digest).toContain('② 构建等腰直角三角形');

    const payload = buildFollowUpContextPayload({
      previousDiagnosis: '先作高线 $AH \\perp BC$。',
      anchors,
      history: [
        {
          id: 't1',
          role: 'user',
          text: '为什么高线长度等于 BH？',
          anchorNumber: 2,
          stepTitle: '构建等腰直角三角形',
          createdAt: 1000,
        },
        {
          id: 't2',
          role: 'assistant',
          text: '因为 $\\angle B = 45^\\circ$ 且 $\\angle AHB = 90^\\circ$。',
          createdAt: 1001,
        },
      ],
      question: '如果改成 30° 怎么办？',
    });

    expect(payload.previousDiagnosis).toContain('AH');
    expect(payload.anchorsSummary).toContain(formatCircledStepNumber(2));
    expect(payload.question).toBe('如果改成 30° 怎么办？');

    const normalized = buildNormalizedConversationHistory(payload, 'SEED_PROMPT');
    expect(normalized[0]).toEqual({ role: 'user', text: 'SEED_PROMPT' });
    expect(normalized[1]?.role).toBe('assistant');
    for (let i = 1; i < normalized.length; i += 1) {
      expect(normalized[i]!.role).not.toBe(normalized[i - 1]!.role);
    }
    expect(normalized[normalized.length - 1]?.role).toBe('assistant');
  });
});
