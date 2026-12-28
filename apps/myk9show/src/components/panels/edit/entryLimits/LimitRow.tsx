import { useId, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { isLimitText } from './limitText';

interface LimitRowProps {
  label: string;
  /** The box's full name for a screen reader, when the row's label alone is ambiguous. */
  ariaLabel?: string | undefined;
  detail?: ReactNode;
  value: string;
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  onChange: (value: string) => void;
}

/** One name and its entry-limit box (MYK9-3700). */
export function LimitRow({
  label,
  ariaLabel,
  detail,
  value,
  placeholder = 'No limit',
  disabled,
  onChange,
}: LimitRowProps) {
  const id = useId();
  return (
    <div className="flex min-h-14 items-center gap-3 border-b border-border/50 py-2">
      <label htmlFor={id} className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        {detail && <span className="block text-sm text-muted-foreground">{detail}</span>}
      </label>
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        aria-label={ariaLabel}
        className="w-28 shrink-0"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={event => {
          if (isLimitText(event.target.value)) onChange(event.target.value);
        }}
      />
    </div>
  );
}
