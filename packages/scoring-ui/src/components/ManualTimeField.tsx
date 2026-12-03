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
 * row of about 48px from sm up (label, input, Max, Use max time, clear button once there is a time);
 * below sm the input takes its own full-width line between label/Max and Use max time (MYK9-2714).
 * `problem` is the one line under the row saying why a Qualified cannot be saved (MYK9-2004).
 * Multi-area classes render one per area.
 */

import React from 'react';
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
      className="flex min-h-12 flex-wrap items-start gap-2 rounded-xl border border-border bg-card px-3 py-0.5 sm:flex-nowrap"
    >
      {label && (
        <label
          htmlFor={inputId}
          className="order-1 flex h-11 sm:order-none flex-shrink-0 items-center text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {label}
        </label>
      )}
      {/* Below sm the input takes its own full-width line between the label/Max line and Use max time, so a time like 0:03.28 is readable (MYK9-2714). Only the non-focusable Max text is reordered, so Tab order (input, Clear, Use max time) matches the visual order at every width. */}
      <div className="order-3 w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">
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
      {maxLabel !== undefined && (
        <span className="order-2 flex h-11 flex-shrink-0 items-center text-xs text-muted-foreground sm:order-none">
          Max: {maxLabel}
        </span>
      )}
      {onUseMax && (
        <button
          type="button"
          onClick={onUseMax}
          className="order-4 ml-auto flex h-11 flex-shrink-0 cursor-pointer items-center rounded-lg border-2 border-border px-2 text-xs font-semibold hover:bg-accent sm:order-none sm:ml-0"
        >
          Use max time
        </button>
      )}
    </div>
    {problem && (
      <p role="alert" className="px-3 pt-1 text-sm font-medium text-red-500">
        {problem}
      </p>
    )}
  </div>
);
