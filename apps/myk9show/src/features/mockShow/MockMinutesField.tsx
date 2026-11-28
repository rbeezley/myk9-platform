import { useState } from 'react';
import { Input } from '@/components/ui/input';

interface MockMinutesFieldProps {
  id: string;
  label: string;
  value: number | null;
  onCommit: (value: number | null) => void;
  disabled?: boolean;
}

/** A whole-minutes box that saves when it loses focus, and only if the number changed. */
export function MockMinutesField({ id, label, value, onCommit, disabled }: MockMinutesFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const text = draft ?? (value === null ? '' : String(value));

  const commit = (input: HTMLInputElement) => {
    if (draft === null) return;
    const trimmed = draft.trim();
    const parsed = trimmed === '' ? null : Number(trimmed);
    // A number field holding junk reports an empty value, so read its validity too.
    const invalid =
      input.validity.badInput || (parsed !== null && (!Number.isInteger(parsed) || parsed < 0));
    if (invalid) {
      setError(true);
      return;
    }
    setError(false);
    setDraft(null);
    if (parsed !== value) onCommit(parsed);
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <Input
          id={id}
          type="number"
          step={1}
          inputMode="numeric"
          min={0}
          value={text}
          onChange={event => {
            setDraft(event.target.value);
            setError(false);
          }}
          onBlur={event => commit(event.currentTarget)}
          disabled={disabled}
          aria-invalid={error}
          className="min-h-11 w-24 text-base"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Type the minutes as a number, like 20.
        </p>
      )}
    </div>
  );
}
