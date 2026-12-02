import type { AiFollowUpContext, TraceAnchorItem, TraceFollowUpTurn } from './types.ts';

export const DEFAULT_MAX_FOLLOW_UP_ROUNDS = 6;
const MAX_DIAGNOSIS_SUMMARY_CHARS = 700;
const MAX_TURN_TEXT_CHARS = 900;
const MAX_ANCHOR_DETAIL_CHARS = 120;

const CIRCLED_NUMBERS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'] as const;

export function formatCircledStepNumber(num: number): string {
  if (num >= 1 && num <= CIRCLED_NUMBERS.length) {
    return CIRCLED_NUMBERS[num - 1]!;
  }
  return `(${num})`;
}

function truncateText(text: string, maxChars: number): string {
  const cleaned = text.trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

/**
 * Retains up to the latest `maxRounds` user+assistant exchange pairs (default 6 rounds = 12 turns),
 * stripping empty messages so multi-turn request payloads remain compact and bounded.
 */
export function trimFollowUpHistory(
  history: readonly TraceFollowUpTurn[] | undefined,
  maxRounds = DEFAULT_MAX_FOLLOW_UP_ROUNDS,
): TraceFollowUpTurn[] {
  if (!history || history.length === 0 || maxRounds <= 0) {
    return [];
  }
  const maxTurns = Math.max(2, Math.round(maxRounds) * 2);
  const nonEmpty = history
    .filter((turn) => turn.text.trim().length > 0)
    .map((turn) => ({
      ...turn,
      text: truncateText(turn.text, MAX_TURN_TEXT_CHARS),
    }));
  if (nonEmpty.length <= maxTurns) {
    return nonEmpty;
  }
  const sliced = nonEmpty.slice(nonEmpty.length - maxTurns);
  // Start cleanly on a user turn if trimming split an earlier pair
  if (sliced[0]?.role === 'assistant') {
    return sliced.slice(1);
  }
  return sliced;
}

/**
 * Formats active spatial anchors (`① ② ③`) into a compact digest of numbers, titles, and locations.
 */
export function formatAnchorsDigest(
  anchors: readonly TraceAnchorItem[] | undefined,
  maxAnchors = 6,
): string {
  if (!anchors || anchors.length === 0) {
    return '（当前暂无编号锚点）';
  }
  return anchors
    .slice(0, maxAnchors)
    .map((anc) => {
      const badge = formatCircledStepNumber(anc.number);
      const coord = `(${Math.round(anc.x)},${Math.round(anc.y)})`;
      const detail = anc.detail ? ` — ${truncateText(anc.detail, MAX_ANCHOR_DETAIL_CHARS)}` : '';
      return `- ${badge} ${anc.title} [坐标 ${coord}]${detail}`;
    })
    .join('\n');
}

/**
 * Builds the structured multi-turn follow-up context payload passed to Gemini / OpenAI-compatible clients.
 */
export function buildFollowUpContextPayload(params: {
  readonly previousDiagnosis: string;
  readonly anchors: readonly TraceAnchorItem[] | undefined;
  readonly history: readonly TraceFollowUpTurn[] | undefined;
  readonly question: string;
  readonly maxRounds?: number;
}): AiFollowUpContext {
  return {
    previousDiagnosis: truncateText(params.previousDiagnosis, MAX_DIAGNOSIS_SUMMARY_CHARS),
    anchorsSummary: formatAnchorsDigest(params.anchors),
    history: trimFollowUpHistory(params.history, params.maxRounds ?? DEFAULT_MAX_FOLLOW_UP_ROUNDS),
    question: params.question.trim(),
  };
}

/**
 * System-level instruction clarifying how the model should answer follow-up questions
 * while keeping existing canvas anchor coordinates coherent.
 */
export function buildFollowUpInstructionAddendum(isVisionInput: boolean): string {
  const visualClause = isVisionInput
    ? 'A fresh canvas image showing the user’s latest strokes/screenshots is attached on the latest turn.'
    : 'A fresh geometric digest of the user’s latest canvas strokes is provided on the latest turn.';

  return [
    'MULTI-TURN FOLLOW-UP MODE (多轮追问延续模式):',
    `- The user is asking a follow-up question building on the prior canvas diagnosis and numbered anchors. ${visualClause}`,
    '- Answer the user’s specific follow-up question directly, clearly, and thoroughly in `diagnosis` (Simplified Chinese + standard LaTeX math `$...$` / `$$...$$`).',
    '- If the follow-up ONLY asks for explanation/reasoning (e.g. "第 ② 步为什么垂直？") and canvas keypoints do not need relocation, return `traceAnchors: []`, `tracePaths: []`, `traceLabels: []` so the existing canvas pins stay intact.',
    '- ONLY if the follow-up asks to revise, switch, or add new visual markers/auxiliary lines (e.g. "换一种辅助线" / "重新标注"), emit the complete updated `traceAnchors`, `tracePaths`, and `traceLabels` in full JSON.',
  ].join('\n');
}

/**
 * Compact prior-turn digest injected as the initial conversation seed message.
 */
export function formatFollowUpContextSeedMessage(ctx: AiFollowUpContext): string {
  return [
    '【上一轮画布分析上下文】',
    `上一轮诊断结论：${ctx.previousDiagnosis || '（无）'}`,
    '当前画布编号锚点清单：',
    ctx.anchorsSummary,
  ].join('\n');
}

export interface NormalizedChatMessage {
  readonly role: 'user' | 'assistant';
  readonly text: string;
}

/**
 * Produces strictly alternating `user -> assistant -> ...` historical turns before the final user query,
 * preventing consecutive same-role entries from violating Gemini / chat completion invariants.
 */
export function buildNormalizedConversationHistory(
  ctx: AiFollowUpContext,
  seedPrompt: string,
): NormalizedChatMessage[] {
  const rawTurns: NormalizedChatMessage[] = [
    { role: 'user', text: seedPrompt },
    {
      role: 'assistant',
      text: JSON.stringify({
        diagnosis: ctx.previousDiagnosis,
        anchorsSummary: ctx.anchorsSummary,
      }),
    },
  ];

  for (const turn of trimFollowUpHistory(ctx.history)) {
    const cleanText = turn.text.trim();
    if (!cleanText) continue;
    const prefix =
      turn.role === 'user' && turn.anchorNumber
        ? `[针对 ${formatCircledStepNumber(turn.anchorNumber)}${turn.stepTitle ? ` ${turn.stepTitle}` : ''}] `
        : '';
    rawTurns.push({
      role: turn.role,
      text: `${prefix}${cleanText}`,
    });
  }

  const normalized: NormalizedChatMessage[] = [];
  for (const msg of rawTurns) {
    const last = normalized[normalized.length - 1];
    if (last && last.role === msg.role) {
      normalized[normalized.length - 1] = {
        role: msg.role,
        text: `${last.text}\n${msg.text}`,
      };
    } else {
      normalized.push(msg);
    }
  }

  // Ensure the final entry before appending the new user turn is `assistant` so roles always alternate
  if (normalized[normalized.length - 1]?.role === 'user') {
    normalized.push({
      role: 'assistant',
      text: ctx.previousDiagnosis || '已理解当前标注上下文，请继续提问。',
    });
  }

  return normalized;
}
