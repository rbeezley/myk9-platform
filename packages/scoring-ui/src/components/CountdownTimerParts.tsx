/**
 * The clock, countdown bar and time warning of the scent work timer card, shared
 * by the AKC and ASCA sheets so the two cannot drift apart (MYK9-3806).
 */

import React from 'react';
import { cn } from '@myk9/ui';
import type { useStopwatch } from '../hooks/useStopwatch';
import { remainingColor } from './MaxTimeRing';
import { StopwatchTime } from './StopwatchTime';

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

/** The bar under the clock that shrinks as the max time runs down. */
export const TimerCountdownBar: React.FC<{ stopwatch: Stopwatch }> = ({ stopwatch }) => {
  const maxTimeMs = stopwatch.getMaxTimeMs();
  if (!(maxTimeMs > 0)) return null;
  return (
    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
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
