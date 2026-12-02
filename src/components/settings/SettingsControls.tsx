import type { ReactNode } from 'react';

export interface SettingToggleRowProps {
  readonly testId: string;
  readonly label: string;
  readonly description?: string;
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly icon?: ReactNode;
}

export function SettingToggleRow({
  testId,
  label,
  description,
  checked,
  onChange,
  icon,
}: SettingToggleRowProps) {
  return (
    <label className="flex items-start justify-between gap-2.5 cursor-pointer select-none">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          {icon}
          <span>{label}</span>
        </div>
        {description && (
          <p className="text-[11px] leading-snug tm-subtle mt-0.5">
            {description}
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        data-testid={testId}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 w-8 h-4.5 rounded-full p-0.5 transition-colors shrink-0 ${
          checked ? 'bg-[var(--tm-accent)]' : 'bg-[var(--tm-border-strong)]'
        }`}
      >
        <span
          className={`block w-3.5 h-3.5 rounded-full shadow-xs transition-transform ${
            checked
              ? 'translate-x-3.5 bg-[var(--tm-accent-ink)]'
              : 'translate-x-0 bg-[var(--tm-surface-solid)]'
          }`}
        />
      </button>
    </label>
  );
}

export interface SettingSliderRowProps {
  readonly testId: string;
  readonly label: string;
  readonly valueText: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly onChange: (val: number) => void;
}

export function SettingSliderRow({
  testId,
  label,
  valueText,
  min,
  max,
  step,
  value,
  onChange,
}: SettingSliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="tm-muted">{label}</span>
        <span className="font-mono tabular-nums font-medium">
          {valueText}
        </span>
      </div>
      <input
        type="range"
        data-testid={testId}
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="tracemind-slider w-full bg-[var(--tm-border-strong)] text-[var(--tm-ink)]"
      />
    </div>
  );
}
