import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { parseClassFeeInput } from './wizardClassFees';

interface ClassFeeBoxProps {
  id: string;
  label: string;
  placeholder: string;
  /** A committed fee: the box shows it, and reads its own text until it is left. */
  value?: number | undefined;
  onCommit?: (fee: number | undefined) => void;
  /** A free-text box whose owner reads the text (the "Set every class to" box). */
  text?: string;
  onTextChange?: (text: string) => void;
  /** An error the owner computed; committed boxes compute their own. */
  error?: string | null;
}

const display = (value: number | undefined) => (value === undefined ? '' : value.toFixed(2));

/**
 * One fee box of the setup fee grid (MYK9-3044). A row box commits when it is left: a valid
 * amount or a blank is written, anything else stays in the box with the reason beside it and
 * writes nothing, so the draft only ever holds a fee the server will price.
 */
export const ClassFeeBox: React.FC<ClassFeeBoxProps> = ({
  id,
  label,
  placeholder,
  value,
  onCommit,
  text,
  onTextChange,
  error,
}) => {
  const [draft, setDraft] = useState(display(value));
  const [ownError, setOwnError] = useState<string | null>(null);

  // A fee written elsewhere ("Set every class to", Undo) replaces what the box shows. Adjusted
  // while rendering when the committed value changes (React's pattern for state derived from
  // a prop); those writes come from buttons, so the box is never mid-edit when they land.
  const [shownValue, setShownValue] = useState(value);
  if (shownValue !== value) {
    setShownValue(value);
    setDraft(display(value));
    setOwnError(null);
  }

  const controlled = onTextChange !== undefined;
  const shown = controlled ? (text ?? '') : draft;
  const message = controlled ? (error ?? null) : ownError;
  const errorId = `${id}-error`;

  const commit = () => {
    if (controlled || !onCommit) return;
    const parsed = parseClassFeeInput(draft);
    if (parsed.kind === 'error') {
      setOwnError(parsed.message);
      return;
    }
    setOwnError(null);
    const fee = parsed.kind === 'set' ? parsed.amount : undefined;
    setDraft(display(fee));
    if (fee !== value) onCommit(fee);
  };

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <div className="relative w-full sm:w-48">
        {shown !== '' && (
          <span className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-sm font-medium text-muted-foreground">
            $
          </span>
        )}
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={shown}
          placeholder={placeholder}
          className="h-11 pl-7 text-sm"
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? errorId : undefined}
          onBlur={commit}
          onChange={event => {
            if (controlled) onTextChange(event.target.value);
            else {
              setDraft(event.target.value);
              if (ownError) setOwnError(null);
            }
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      </div>
      {message && (
        <p id={errorId} className="text-sm text-destructive">
          {message}
        </p>
      )}
    </div>
  );
};
