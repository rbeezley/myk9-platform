import React, { useState } from 'react';
import { Input } from '@/components/ui/input';

interface LimitBoxProps {
  id: string;
  /** Names the box for a screen reader, e.g. "Container Novice A, Fri Trial 1". */
  ariaLabel: string;
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
  /** A reason the saved number is unusual but allowed (never blocks). */
  warning?: string | null;
  placeholder?: string;
}

const display = (value: number | undefined) => (value === undefined ? '' : String(value));

/**
 * One entry-limit box of the setup Limits step (MYK9-3043). Only a whole number from 1 to 99999
 * can be typed, so a box never holds a limit the server would refuse; commits when left or on
 * Enter. Empty means no limit (a judge day then takes the show default).
 */
export const LimitBox: React.FC<LimitBoxProps> = ({
  id,
  ariaLabel,
  value,
  onCommit,
  warning,
  placeholder = 'None',
}) => {
  const [draft, setDraft] = useState(display(value));
  // A limit written elsewhere (Fill empty, Copy, Clear all, Undo) replaces what the box shows.
  const [shownValue, setShownValue] = useState(value);
  if (shownValue !== value) {
    setShownValue(value);
    setDraft(display(value));
  }

  const commit = () => {
    const next = draft === '' ? undefined : Number(draft);
    if (next !== value) onCommit(next);
  };

  const message = warning ?? null;
  const messageId = `${id}-note`;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        value={draft}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-describedby={message ? messageId : undefined}
        className="h-11 min-w-[4.5rem] text-right text-sm"
        onBlur={commit}
        onChange={event => {
          // Only a whole number from 1 to 99999 (or nothing) can be typed, so a box never holds a
          // limit the server would refuse and there is nothing to refuse or lose on navigation.
          if (!/^(?:[1-9]\d{0,4})?$/.test(event.target.value)) return;
          setDraft(event.target.value);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      {message && (
        <p id={messageId} className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  );
};
