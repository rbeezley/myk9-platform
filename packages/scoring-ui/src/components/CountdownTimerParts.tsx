/**
 * The clock, countdown bar and time warning of the scent work timer card, shared
 * by the scent work sheets so they cannot drift apart (MYK9-3806). UKC takes the
 * bar only, and in dual mode gives it the element clock.
 */

import React from 'react';
import { cn } from '@myk9/ui';
import type { useStopwatch } from '../hooks/useStopwatch';
import { remainingColor } from './MaxTimeRing';
import { StopwatchTime, type StopwatchClock } from './StopwatchTime';

type Stopwatch = ReturnType<typeof useStopwatch>;

export const TimerClock: React.FC<{ stopwatch: Stopwatch }> = ({ stopwatch }) => (
  <span
    className={cn(
      'transition-colors duration-300',
      stopwatch.shouldShow30SecondWarning() && 'text-amber-500',
      stopwatch.isTimeExpired() && 'text-red-500 animate-pulse'
    )}
  >
    <StopwatchTime stopwatch={stopwatch} />
  </span>
);

/**
 * "Remaining: 2:41.20" once the clock has run. Blank before that, holding its
 * height so Stop appears where Start was tapped (MYK9-3611). The max time itself
 * is beside each recorded-time field (owner, MYK9-3806).
 */
export const TimerRemainingLine: React.FC<{
  stopwatch: StopwatchClock;
  maxTimeSeconds: number;
  remainingText: (elapsedMs: number) => string;
  /** UKC dual mode counts down the element time, under a search time clock. */
  label?: string;
}> = ({ stopwatch, maxTimeSeconds, remainingText, label = 'Remaining' }) => (
  <StopwatchTime stopwatch={stopwatch}>
    {elapsedMs =>
      elapsedMs > 0 && maxTimeSeconds > 0 ? `${label}: ${remainingText(elapsedMs)}` : '\u00a0'
    }
  </StopwatchTime>
);

/** The bar under the clock that shrinks as the max time runs down. */
export const TimerCountdownBar: React.FC<{ stopwatch: StopwatchClock; className?: string }> = ({
  stopwatch,
  className,
}) => {
  const maxTimeMs = stopwatch.getMaxTimeMs();
  if (!(maxTimeMs > 0)) return null;
  return (
    <div
      className={cn('mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}
      data-testid="max-time-bar"
    >
      <StopwatchTime stopwatch={stopwatch}>
        {elapsedMs => {
          const remainingMs = Math.max(0, maxTimeMs - elapsedMs);
          return (
            <div
              className="h-full rounded-full transition-all duration-300 ease-linear"
              style={{
                width: `${(remainingMs / maxTimeMs) * 100}%`,
                backgroundColor: remainingColor(remainingMs),
              }}
            />
          );
        }}
      </StopwatchTime>
    </div>
  );
};

export const TimerWarningBanner: React.FC<{ message: string | null | undefined }> = ({
  message,
}) =>
  message ? (
    <div
      className={cn(
        'rounded-lg border px-3 py-2 text-center text-sm font-semibold',
        message === 'Time Expired'
          ? 'border-red-500 bg-red-500/10 text-red-600'
          : 'border-amber-400 bg-amber-400/10 text-amber-500'
      )}
    >
      {message}
    </div>
  ) : null;
