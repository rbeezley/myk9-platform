import React, { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { useLimitRefusals } from './limitRefusals';
import { parseLimitInput } from './wizardLimits';

interface LimitBoxProps {
  id: string;
  /** Names the box for a screen reader, e.g. "Container Novice A, Fri Trial 1". */
  ariaLabel: string;
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
  /** A reason the saved number is unusual but allowed (never blocks). */
  warning?: string | null;
  /** Finishes "or leave empty ..." in a refusal; a judge's blank uses the default capacity. */
  blankMeans?: string;
  /** What a refused box reports it kept when it had no number. */
  blankLabel?: string;
  placeholder?: string;
}

const display = (value: number | undefined) => (value === undefined ? '' : String(value));

const keptNote = (value: number | undefined, blankLabel: string) =>
  value === undefined ? `Kept ${blankLabel}.` : `Kept ${value}.`;

/**
 * One entry-limit box of the setup Limits step (MYK9-3043). Digits only; commits when left or
 * on Enter. A refused number (0, too large) goes back to what the box had and says why beside
 * it, so the draft only ever holds a limit the server will accept. Empty means no limit.
 */
export const LimitBox: React.FC<LimitBoxProps> = ({
  id,
  ariaLabel,
  value,
  onCommit,
  warning,
  blankMeans,
  blankLabel = 'no limit',
  placeholder = 'None',
}) => {
  const [draft, setDraft] = useState(display(value));
  // A refusal outlives this box (the accordion unmounts closed trials), so start from the store.
  const setRefusal = useLimitRefusals(state => state.setRefusal);
  const [refused, setRefused] = useState<string | null>(
    () => useLimitRefusals.getState().refusals[id] ?? null
  );
  // A limit written elsewhere (Fill empty, Copy, Clear all, Undo) replaces what the box shows.
  const [shownValue, setShownValue] = useState(value);
  if (shownValue !== value) {
    setShownValue(value);
    setDraft(display(value));
    setRefused(null);
  }

  // Next on the step reads this, so a refused entry blocks it instead of vanishing with the box.
  useEffect(() => {
    setRefusal(id, refused);
  }, [id, refused, setRefusal]);

  const commit = () => {
    const parsed = parseLimitInput(draft, blankMeans);
    if (parsed.kind === 'error') {
      setDraft(display(value));
      setRefused(`${parsed.message} ${keptNote(value, blankLabel)}`);
      return;
    }
    setRefused(null);
    const next = parsed.kind === 'set' ? parsed.value : undefined;
    setDraft(display(next));
    if (next !== value) onCommit(next);
  };

  const message = refused ?? warning ?? null;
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
        aria-invalid={refused ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        className="h-11 min-w-[4.5rem] text-right text-sm"
        onBlur={commit}
        onChange={event => {
          // Digits only; anything else cannot be typed at all.
          if (!/^\d{0,6}$/.test(event.target.value)) return;
          setDraft(event.target.value);
          setRefused(null);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      {message && (
        <p
          id={messageId}
          className={refused ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
        >
          {message}
        </p>
      )}
    </div>
  );
};
