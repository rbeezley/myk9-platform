/**
 * A date or time input that keeps what the secretary is typing (MYK9-3270, Codex PR 5510 r1-r3).
 *
 * A native date or time box reports an empty value with `validity.badInput` while it is half typed,
 * and no second change event fires when the last segment is deleted. So the box shows a local draft,
 * and the stored value changes only for a complete value or an intentional clear:
 *  - complete value: committed at once;
 *  - half typed: nothing committed, `onIncomplete(true)` so the card can say so;
 *  - blur: an empty, complete box is an intentional clear (committed); a half-typed box goes back to
 *    the stored value, so what is shown is always what Review and save use.
 */
import React, { useState } from 'react';
import { Input } from '@/components/ui/input';

type InputProps = Omit<
  React.ComponentProps<typeof Input>,
  'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'type'
>;

export interface DraftNativeInputProps extends InputProps {
  type: 'date' | 'time';
  /** The stored value shown (`YYYY-MM-DD` or `HH:MM`), '' for none. */
  stored: string;
  /** What the box shows once cleared: '' for a date, the default time for a time. */
  emptyValue?: string;
  /** A complete value, or null for an intentional clear. */
  onCommit: (next: string | null) => void;
  onIncomplete?: (incomplete: boolean) => void;
}

export const DraftNativeInput: React.FC<DraftNativeInputProps> = ({
  stored,
  emptyValue = '',
  onCommit,
  onIncomplete,
  ...props
}) => {
  const [draft, setDraft] = useState(stored);
  const [seenStored, setSeenStored] = useState(stored);
  const [incomplete, setIncompleteState] = useState(false);

  // The stored value changed elsewhere (the date was cleared, a default time arrived): follow it,
  // unless the secretary is in the middle of typing.
  if (seenStored !== stored) {
    setSeenStored(stored);
    if (!incomplete) setDraft(stored);
  }

  const setIncomplete = (value: boolean) => {
    if (incomplete === value) return;
    setIncompleteState(value);
    onIncomplete?.(value);
  };

  return (
    <Input
      {...props}
      value={draft}
      aria-invalid={props['aria-invalid'] ?? undefined}
      onChange={event => {
        const { value, validity } = event.target;
        setDraft(value);
        if (validity.badInput) {
          setIncomplete(true);
          return;
        }
        setIncomplete(false);
        onCommit(value || null);
      }}
      onBlur={event => {
        const box = event.target;
        // What the box must show now: the stored value after a half-typed entry, the value a clear
        // resolves to after an intentional clear (a time goes back to its default).
        const effective = box.validity.badInput
          ? stored
          : box.value === ''
            ? emptyValue
            : box.value;
        if (!box.validity.badInput && box.value === '' && stored !== emptyValue) onCommit(null);
        setIncomplete(false);
        setDraft(effective);
        // React skips a state change that equals the draft, and a half-typed box reads '' like an empty one,
        // so the native segments are reset directly (assigning '' clears them).
        if (box.validity.badInput || box.value !== effective) box.value = effective;
      }}
    />
  );
};
