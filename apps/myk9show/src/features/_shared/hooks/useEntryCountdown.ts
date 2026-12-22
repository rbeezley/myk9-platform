import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { useCountdown, type CountdownValue } from './useCountdown';

/**
 * The landing's countdown to the show's closing MOMENT (MYK9-2686): the close day plus the
 * stored close time, read in the show's entry-window zone. Every styled landing and its hero or
 * final call-to-action calls this, so an Enter button leaves at the same minute the server
 * starts refusing. A hand-built fixture with no `entryWindow` counts to the end of the day, in
 * the landing's own zone, as before.
 *
 * MYK9-3349: a cancelled show has no close to speak of. It reads as neither counting down nor
 * closed, so the styles fall through to the "cancelled" pending copy. `closeAhead` is what gates
 * any "closes <date>" wording; `!closed` alone would let it through.
 */
export function useEntryCountdown(
  entryCloseDate: string | null,
  timezone: string,
  entryWindow?: LandingEntryWindow
): CountdownValue & { closeAhead: boolean } {
  const countdown = useCountdown(
    entryCloseDate,
    entryWindow?.timeZone ?? timezone,
    entryWindow?.closeTime
  );
  if (usePendingEntryCopy().kind === 'cancelled') {
    return { ...countdown, closed: false, hasTarget: false, closeAhead: false };
  }
  return { ...countdown, closeAhead: !countdown.closed };
}
