import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MessageSquare } from 'lucide-react';
import { formatCircledStepNumber, type TraceFollowUpTurn } from '../core/ai/index.ts';
import { RichMathText } from './RichMathText.tsx';

export interface TraceFollowUpListProps {
  readonly history: readonly TraceFollowUpTurn[];
}

/**
 * Collapsible multi-turn follow-up conversation stream rendered inside TraceControlPanel
 * with KaTeX formula support and anchored step badges.
 */
export function TraceFollowUpList({ history }: TraceFollowUpListProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (history.length > 0 && isExpanded && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [history.length, isExpanded]);

  if (history.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="followup-history-panel"
      className="border-t tm-divider shrink-0"
    >
      <button
        type="button"
        data-testid="followup-history-toggle"
        onClick={() => setIsExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between px-3.5 py-2 text-[11px] font-medium tm-muted hover:bg-[var(--tm-surface-subtle)] transition-colors"
      >
        <span className="inline-flex items-center gap-1.5">
          <MessageSquare className="w-3 h-3 tm-subtle" />
          <span>追问对话 · {Math.ceil(history.length / 2)} 轮</span>
        </span>
        {isExpanded ? (
          <ChevronUp className="w-3.5 h-3.5 tm-subtle" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 tm-subtle" />
        )}
      </button>

      {isExpanded && (
        <div
          ref={scrollRef}
          data-testid="followup-history-list"
          className="px-3.5 pb-2.5 max-h-36 overflow-y-auto space-y-2"
        >
          {history.map((turn) => (
            <div
              key={turn.id}
              data-testid={`followup-turn-${turn.role}`}
              className={`rounded-xl px-2.5 py-1.5 text-[11px] leading-relaxed ${
                turn.role === 'user'
                  ? 'bg-[var(--tm-surface-subtle)] text-[var(--tm-ink)]'
                  : 'border tm-divider tm-muted'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-0.5 text-[10px] tm-subtle">
                <span className="font-medium text-[var(--tm-ink)]">
                  {turn.role === 'user' ? '追问' : 'AI 解答'}
                </span>
                {turn.anchorNumber !== undefined && (
                  <span className="px-1 rounded bg-[var(--tm-surface-subtle)] font-medium">
                    {formatCircledStepNumber(turn.anchorNumber)}
                  </span>
                )}
              </div>
              <RichMathText text={turn.text} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
