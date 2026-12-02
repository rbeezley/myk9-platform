import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { useCountdown, type CountdownValue } from './useCountdown';

/**
 * The landing's countdown to the show's closing MOMENT (MYK9-2686): the close day plus the
 * stored close time, read in the show's entry-window zone. Every styled landing and its hero or
 * final call-to-action calls this, so an Enter button leaves at the same minute the server
 * starts refusing. A hand-built fixture with no `entryWindow` counts to the end of the day, in
 * the landing's own zone, as before.
 */
export function useEntryCountdown(
  entryCloseDate: string | null,
  timezone: string,
  entryWindow?: LandingEntryWindow
): CountdownValue {
  return useCountdown(entryCloseDate, entryWindow?.timeZone ?? timezone, entryWindow?.closeTime);
}
