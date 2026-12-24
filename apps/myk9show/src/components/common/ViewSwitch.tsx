import { cn } from '@/lib/utils';

interface ViewSwitchProps<T extends string> {
  /** Accessible name for the pair, e.g. "How to list your entries". */
  label: string;
  options: readonly { id: T; label: string; detail?: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** Two or more ways to see one list, as joined buttons with the chosen one pressed. */
export function ViewSwitch<T extends string>({
  label,
  options,
  value,
  onChange,
}: ViewSwitchProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex max-w-full overflow-x-auto rounded-xl border border-border"
    >
      {options.map(option => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            'min-h-[44px] px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
            value === option.id ? 'bg-primary/10 text-primary' : 'text-foreground'
          )}
        >
          {option.label}
          {option.detail && (
            <span className="block text-xs font-normal text-muted-foreground">{option.detail}</span>
          )}
        </button>
      ))}
    </div>
  );
}
