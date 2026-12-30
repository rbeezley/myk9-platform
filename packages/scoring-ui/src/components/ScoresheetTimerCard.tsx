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
import { Card, cn } from '@myk9/ui';
import { recoveryNotice, type TimerRecovery } from '../utils/runTimerStorage';

// No `min-w-0` on either button: a label that does not fit beside its neighbour
// wraps the row instead of being clipped (MYK9-3611). Reset wraps below, so the
// primary button stays put.
/** Primary timer button (Start, Stop, Resume): fills the row beside Reset. */
export const timerPrimaryButtonClass =
  'h-20 flex-[2] whitespace-normal rounded-xl px-2 text-2xl font-semibold leading-none shadow-sm hover:brightness-110';

/** Start and Resume: green for go, against the red Stop (owner, MYK9-3806). */
export const timerStartButtonClass = `${timerPrimaryButtonClass} bg-green-600 text-white hover:bg-green-700`;

/** Secondary timer button (Reset, Finish): the smaller half of the row. */
export const timerSecondaryButtonClass =
  'ml-auto h-20 flex-none gap-2 rounded-xl px-4 text-base font-semibold';

export interface ScoresheetTimerCardProps {
  /** Scent sheets: the clock and the line under it sit in the middle. */
  centered?: boolean;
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
  /** The dual timer's element row: above the clock, but under the controls on
   * phones so Start and Stop stay above the Save bar at large text (MYK9-3619). */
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
  centered = false,
  children,
}) => (
  <Card
    className="relative flex flex-col overflow-hidden p-2 sm:block sm:p-3"
    data-testid="scoresheet-timer-card"
  >
    {/* mt-6 on phones: Finish ends the run, so keep it clear of a low tap on Stop. */}
    {above && <div className="order-last mt-6 sm:order-none sm:mb-2 sm:mt-0">{above}</div>}
    {/* INTENT: nothing here may wrap by content width. "Remaining: 2:54.72" is
        wider than "Max Time: 3:00", so a wrapping row moves Stop away from where
        the judge just tapped Start. Phones always stack (MYK9-3611). */}
    <div
      className={cn(
        'flex flex-col',
        centered
          ? 'items-center text-center'
          : 'sm:flex-row sm:items-center sm:justify-between sm:gap-3'
      )}
    >
      <div>
        {label && (
          <div className="text-xs uppercase leading-none tracking-wider text-muted-foreground">
            {label}
          </div>
        )}
        <div className="text-4xl font-bold tabular-nums leading-tight tracking-tight">{clock}</div>
      </div>
      <div className={cn('flex min-w-0 items-center gap-2', !centered && 'self-end sm:self-auto')}>
        {limit && (
          <div
            className={cn('text-sm tabular-nums text-muted-foreground', !centered && 'text-right')}
          >
            {limit}
          </div>
        )}
        {aside}
      </div>
    </div>
    {progress}
    <div className="mt-1 flex flex-wrap gap-2 sm:mt-2">{children}</div>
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
