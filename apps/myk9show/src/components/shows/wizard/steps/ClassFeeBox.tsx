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
  /** The message beside the box that the owner computed (set-all text, junior fee limit). */
  error?: string | null;
  /** A quiet line under the box, such as a fee the trials disagreed on. */
  note?: string | null;
}

// Digits, periods and commas can be typed; parseClassFeeInput refuses a comma and a second
// period on leaving the box. Dropping a comma keystroke instead would turn "20,5" into $205.
const FEE_TEXT = /^[\d.,]{0,9}$/;

const keptNote = (value: number | undefined) =>
  value === undefined ? 'Kept the show fee.' : `Kept $${value.toFixed(2)}.`;

const display = (value: number | undefined) => (value === undefined ? '' : value.toFixed(2));

/**
 * One fee box of the setup fee grid (MYK9-3044). Only digits, periods and commas can be typed.
 * A row box commits when it is left: a valid amount or a blank is written; anything else ($0,
 * too large, a decimal comma) is refused with the reason beside the box, and the box shows the fee it kept, so the
 * draft only ever holds a fee the server will price and the box never holds text it does not.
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
  note,
}) => {
  const [draft, setDraft] = useState(display(value));
  // Why the last amount typed was not taken; the box already shows the fee it kept.
  const [refused, setRefused] = useState<string | null>(null);

  // A fee written elsewhere ("Set every class to", Undo) replaces what the box shows. Adjusted
  // while rendering when the committed value changes (React's pattern for state derived from
  // a prop); those writes come from buttons, so the box is never mid-edit when they land.
  const [shownValue, setShownValue] = useState(value);
  if (shownValue !== value) {
    setShownValue(value);
    setDraft(display(value));
    setRefused(null);
  }

  const controlled = onTextChange !== undefined;
  const shown = controlled ? (text ?? '') : draft;
  const message = refused ?? error ?? null;
  const errorId = `${id}-error`;

  const commit = () => {
    if (controlled || !onCommit) return;
    const parsed = parseClassFeeInput(draft);
    if (parsed.kind === 'error') {
      // Never left holding text that is not a fee: the box goes back to the fee it has, and
      // says why, so moving on can never save or lose a half-typed amount.
      setDraft(display(value));
      setRefused(`${parsed.message} ${keptNote(value)}`);
      return;
    }
    setRefused(null);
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
            const next = event.target.value;
            // No letters, signs or spaces can be typed at all.
            if (!FEE_TEXT.test(next)) return;
            if (controlled) onTextChange(next);
            else {
              setDraft(next);
              setRefused(null);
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
      {note && <p className="text-sm text-muted-foreground sm:max-w-48">{note}</p>}
    </div>
  );
};
