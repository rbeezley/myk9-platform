/**
 * ManualTimeField -- the typed-time row under the timer (MYK9-1501).
 *
 * The text goes through the shared DurationInput (MYK9-1503): digits fill from the
 * right, a live line says what was understood, and the stored value stays the
 * stopwatch's "m:ss.cc". Text that is not yet a time is held as typed so the
 * sheet can refuse to submit it.
 *
 * The judge may type a time instead of (or to correct) the stopwatch, so this
 * stays on every sheet, one tap away whenever the timer is stopped. One compact
 * row: label, input (with a clear button once there is a time), and the area's
 * max time as a button that fills it in (owner, MYK9-3806). Over a time already
 * recorded, the first tap only asks "Replace?" and a second tap replaces it.
 * A labelled (multi-area) field wraps below sm: the label on line 1, the input and
 * button on line 2 (MYK9-2714 keeps the time readable, MYK9-3002 the card short).
 * The input keeps 11rem so a time like 0:03.28 is never clipped (MYK9-3034), and
 * the button wraps to its own line on a phone too narrow for both.
 * `problem` is the one line under the row saying why a Qualified cannot be saved (MYK9-2004).
 * Multi-area classes render one per area.
 */

import React, { useEffect, useState } from 'react';
import { cn } from '@myk9/ui';
import { DurationInput } from './DurationInput';

export interface ManualTimeFieldProps {
  /** Visible label ("Area 1", "Recorded time"). Omit for a single unlabelled area. */
  label?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  /** Accessible name for the input; also names the clear button. */
  ariaLabel: string;
  /** "3:00" or "Not set"; omit when the sheet has no per-area max. */
  maxLabel?: string | undefined;
  /** Why a Qualified cannot be saved with this time (MYK9-2004); shown under the row. */
  problem?: string | null | undefined;
  /** Sets the time to the class limit in one tap; omit when the class has no limit. */
  onUseMax?: (() => void) | undefined;
  inputId?: string;
  testId?: string;
}

/** How long "Replace?" waits for the second tap. */
const REPLACE_CONFIRM_MS = 4000;

/** The max time, as the button that records it. */
const MaxTimeButton: React.FC<{
  name: string;
  value: string;
  maxLabel: string | undefined;
  onUseMax: () => void;
}> = ({ name, value, maxLabel, onUseMax }) => {
  // The recorded time the judge was asked about; a different one asks again.
  const [askedAbout, setAskedAbout] = useState<string | null>(null);
  const asking = askedAbout !== null && askedAbout === value;

  useEffect(() => {
    if (askedAbout === null) return;
    const timer = setTimeout(() => setAskedAbout(null), REPLACE_CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [askedAbout]);

  return (
    <button
      type="button"
      onClick={() => {
        if (value && !asking) return setAskedAbout(value);
        setAskedAbout(null);
        onUseMax();
      }}
      aria-label={name}
      aria-description={asking ? 'Tap again to replace the recorded time' : maxLabel}
      className={cn(
        'flex h-11 min-w-[6rem] flex-shrink-0 cursor-pointer flex-col items-center justify-center rounded-lg border-2 px-2 text-sm font-semibold tabular-nums leading-tight',
        asking
          ? 'border-amber-500 bg-amber-500/15 text-foreground'
          : 'border-primary/60 bg-primary/10 text-primary hover:bg-primary/20'
      )}
    >
      {asking ? 'Replace?' : maxLabel ? `Max ${maxLabel}` : 'Use max time'}
    </button>
  );
};

export const ManualTimeField: React.FC<ManualTimeFieldProps> = ({
  label,
  value,
  onChange,
  ariaLabel,
  maxLabel,
  problem,
  onUseMax,
  inputId,
  testId,
}) => (
  <div>
    <div
      data-testid={testId ? `${testId}-row` : undefined}
      className="flex min-h-12 flex-wrap items-start gap-2 gap-y-0 rounded-xl border border-border bg-card px-3 py-0.5 sm:flex-nowrap"
    >
      {label && (
        <label
          htmlFor={inputId}
          className="order-[-2] flex h-8 flex-shrink-0 sm:h-11 items-center text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:order-none"
        >
          {label}
        </label>
      )}
      {/* Below sm a labelled row puts the label on line 1; the label and spacer alone are reordered, so Tab follows the visual order. */}
      <div className="min-w-[11rem] flex-1">
        <DurationInput
          kind="search"
          id={inputId}
          value={value}
          onChange={onChange}
          ariaLabel={ariaLabel}
          testId={testId}
          clearLabel={`Clear ${ariaLabel}`}
          className="h-11 rounded-lg border-2 pr-11 text-center font-mono text-base font-medium focus:border-primary"
        />
      </div>
      {maxLabel !== undefined && !onUseMax && (
        <span className="flex h-11 flex-shrink-0 items-center text-xs text-muted-foreground">
          Max: {maxLabel}
        </span>
      )}
      {label && <span aria-hidden="true" className="order-[-1] h-0 basis-full sm:hidden" />}
      {onUseMax && (
        <MaxTimeButton
          name={label ? `Use max time for ${label}` : 'Use max time'}
          value={value}
          maxLabel={maxLabel}
          onUseMax={onUseMax}
        />
      )}
    </div>
    {problem && (
      <p role="alert" className="px-3 pt-1 text-sm font-medium text-red-500">
        {problem}
      </p>
    )}
  </div>
);
