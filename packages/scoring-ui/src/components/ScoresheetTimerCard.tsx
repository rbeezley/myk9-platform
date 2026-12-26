/**
 * ScoresheetTimerCard -- the compact timer block every timed sheet shares
 * (MYK9-1501).
 *
 * Elapsed time and the remaining/limit line sit in one block, with the thin
 * progress bar under them and the controls on a single row beneath
 * (Start/Stop/Resume with Reset beside it). Each sport passes in its own live
 * pieces wrapped in `<StopwatchTime>` and its own buttons: the timer logic is
 * the sport's, this only owns the shape.
 */

import React, { type ReactNode } from 'react';
import { Card } from '@myk9/ui';
import { recoveryNotice, type TimerRecovery } from '../utils/runTimerStorage';

// No `min-w-0` on either button: a label that does not fit beside its neighbour
// wraps the row instead of being clipped (MYK9-3611). A wrapped Reset keeps its
// own size, on the right where it was.
/** Primary timer button (Start, Stop, Resume): fills the row beside Reset. */
export const timerPrimaryButtonClass =
  'h-20 flex-[2] whitespace-normal rounded-xl text-2xl font-semibold leading-none shadow-sm hover:brightness-110';

/** Secondary timer button (Reset, Finish): the smaller half of the row. */
export const timerSecondaryButtonClass =
  'ml-auto h-20 flex-none gap-2 rounded-xl px-4 text-base font-semibold';

export interface ScoresheetTimerCardProps {
  /** The big elapsed time. */
  clock: ReactNode;
  /** Small label above the clock ("Search Time"). */
  label?: ReactNode;
  /** "Remaining 2:41.20" / "Max Time: 3:00" and the like, to the right of the clock. */
  limit?: ReactNode;
  /** A ring or similar, beside the limit line. */
  aside?: ReactNode;
  /** The thin remaining-time bar. */
  progress?: ReactNode;
  /** Anything that belongs above the clock (the dual timer's element row). */
  above?: ReactNode;
  /** What a reload did to this run; says so plainly under the controls (MYK9-2007). */
  recovery?: TimerRecovery;
  /** The controls row: buttons only. */
  children: ReactNode;
}

export const ScoresheetTimerCard: React.FC<ScoresheetTimerCardProps> = ({
  clock,
  label,
  limit,
  aside,
  progress,
  above,
  recovery,
  children,
}) => (
  <Card className="relative overflow-hidden p-3" data-testid="scoresheet-timer-card">
    {above}
    {/* Large text on a phone: the limit drops under the clock rather than
        painting over its digits (MYK9-3611). */}
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div>
        {label && (
          <div className="text-xs uppercase leading-none tracking-wider text-muted-foreground">
            {label}
          </div>
        )}
        <div className="text-4xl font-bold tabular-nums leading-tight tracking-tight">{clock}</div>
      </div>
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {limit && (
          <div className="text-right text-sm tabular-nums text-muted-foreground">{limit}</div>
        )}
        {aside}
      </div>
    </div>
    {progress}
    <div className="mt-2 flex flex-wrap gap-2">{children}</div>
    {recoveryNotice(recovery ?? null) && (
      <p
        role="status"
        data-testid="timer-recovery-notice"
        className="mt-2 text-sm text-muted-foreground"
      >
        {recoveryNotice(recovery ?? null)}
      </p>
    )}
  </Card>
);
