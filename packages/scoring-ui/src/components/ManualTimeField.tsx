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
 * row of about 48px: label, input, Max, Use max time, and a clear button once there is a time.
 * A labelled (multi-area) field wraps below sm into two lines: label and Max, then the input with
 * Use max time beside it (MYK9-2714 keeps the time readable, MYK9-3002 keeps the card short).
 * An unlabelled field keeps the one row from sm up; below sm the input keeps the same 11rem minimum
 * so a time like 0:03.28 is never clipped behind the clear button (MYK9-3034), and Use max time wraps
 * to its own line on a phone too narrow for both.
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
      {/* Labelled (multi-area) rows, below sm: line 1 is the label and Max, line 2 the input with Use max time beside it (MYK9-3002); the input keeps at least 11rem so a time like 0:03.28 stays readable (MYK9-2714); on a phone too narrow for both, Use max time wraps to its own line instead of squeezing the input. Only the non-interactive label, Max and the line-break spacer are reordered; the input, Clear and Use max time stay in DOM order, so Tab follows the visual order. */}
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
      {maxLabel !== undefined && (
        <span
          className={`flex flex-shrink-0 items-center text-xs text-muted-foreground ${
            label ? 'order-[-1] h-8 sm:order-none sm:h-11' : 'h-11'
          }`}
        >
          Max: {maxLabel}
        </span>
      )}
      {label && <span aria-hidden="true" className="order-[-1] h-0 basis-full sm:hidden" />}
      {onUseMax && (
        <button
          type="button"
          onClick={onUseMax}
          aria-label={label ? `Use max time for ${label}` : undefined}
          className="flex h-11 flex-shrink-0 cursor-pointer items-center rounded-lg border-2 border-border px-2 text-xs font-semibold hover:bg-accent"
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
