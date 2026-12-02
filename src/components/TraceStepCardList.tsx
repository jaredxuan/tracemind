import { MessageSquarePlus } from 'lucide-react';
import { resolveStrokeDisplayColor, type ThemeMode } from '../core/canvas/index.ts';
import { RichMathText } from './RichMathText.tsx';

export interface TraceStepCardData {
  readonly index: number;
  readonly stepIndex: number;
  readonly number: number;
  readonly title: string;
  readonly detail: string;
  readonly gridCell: string;
  readonly color: string;
}

export interface TraceStepCardListProps {
  readonly cards: readonly TraceStepCardData[];
  readonly activeFocusStep: number | null;
  readonly pinnedStepIndex: number | null;
  readonly theme: ThemeMode;
  readonly onHoverStep: (stepIndex: number | null) => void;
  readonly onSelectStep: (stepIndex: number) => void;
  readonly onAskStep?: (card: TraceStepCardData) => void;
}

/**
 * Linked numbered step cards (① ② ③) rendered inside TraceControlPanel,
 * highlighting corresponding spatial anchors and magnifier loupe on hover or click,
 * with inline Markdown + KaTeX rendering and one-click follow-up prefill.
 */
export function TraceStepCardList({
  cards,
  activeFocusStep,
  pinnedStepIndex,
  theme,
  onHoverStep,
  onSelectStep,
  onAskStep,
}: TraceStepCardListProps) {
  if (cards.length === 0) {
    return (
      <div
        data-testid="trace-step-list"
        className="px-3.5 py-4 text-[11px] tm-subtle text-center"
      >
        暂无分解步骤卡片，可查看上方诊断或继续追问。
      </div>
    );
  }

  return (
    <div
      data-testid="trace-step-list"
      className="overflow-y-auto divide-y tm-divider flex-1 min-h-[76px]"
    >
      {cards.map((card) => {
        const isLinked = activeFocusStep === card.stepIndex;
        const isPinned = pinnedStepIndex === card.stepIndex;
        const accent = resolveStrokeDisplayColor(card.color, theme);

        return (
          <div
            key={`${card.number}-${card.index}`}
            role="button"
            tabIndex={0}
            data-testid={`trace-step-item-${card.index}`}
            aria-pressed={isPinned}
            onMouseEnter={() => onHoverStep(card.stepIndex)}
            onMouseLeave={() => onHoverStep(null)}
            onClick={() => onSelectStep(card.stepIndex)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectStep(card.stepIndex);
              }
            }}
            className={`group w-full text-left px-3.5 py-2.5 transition-colors duration-150 cursor-pointer outline-none focus-visible:bg-[var(--tm-surface-subtle)] ${
              isLinked
                ? 'bg-[var(--tm-surface-subtle)]'
                : 'hover:bg-[var(--tm-surface-subtle)]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <span
                style={{
                  backgroundColor: isLinked ? accent : undefined,
                  borderColor: isLinked ? accent : undefined,
                }}
                className={`w-5 h-5 mt-0.5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 tabular-nums border transition-colors ${
                  isLinked
                    ? 'text-white dark:text-zinc-900'
                    : 'bg-zinc-100 text-zinc-800 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-600'
                }`}
              >
                {card.number}
              </span>

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-1.5">
                  <RichMathText
                    text={card.title}
                    inline
                    className="text-xs font-medium leading-snug"
                  />

                  <div className="flex items-center gap-1 shrink-0">
                    {onAskStep && (
                      <button
                        type="button"
                        data-testid={`step-followup-btn-${card.index}`}
                        title={`针对第 ${card.number} 步追问`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAskStep(card);
                        }}
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-medium transition-all ${
                          isLinked || isPinned
                            ? 'opacity-100 bg-[var(--tm-surface-subtle)] text-[var(--tm-ink)]'
                            : 'opacity-0 group-hover:opacity-100 focus:opacity-100 tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
                        }`}
                      >
                        <MessageSquarePlus className="w-2.5 h-2.5" />
                        <span>追问</span>
                      </button>
                    )}

                    {card.gridCell && (
                      <span className="text-[10px] font-mono tabular-nums tm-subtle">
                        {card.gridCell}
                      </span>
                    )}
                  </div>
                </div>

                <RichMathText
                  text={card.detail}
                  className="mt-1 text-[11px] leading-relaxed tm-muted"
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
