import type { Show } from '@/types/show-types';
import { getEntryWindowTimezone, type EntryWindowTrial } from '@/utils/entryWindowDate';
import { formatEntryTime, formatEntryWindowLabel } from '@/features/_shared/entryWindowMoment';

/**
 * What every styled landing needs to print and judge the entry window (MYK9-2686): the show's
 * entry-window zone (its first trial's, as the server resolves it), the stored clock times, and
 * the shared formatted labels. A family keeps formatting its own DATE as it always has and
 * appends `openTimeLabel` / `closeTimeLabel`; the full labels ("Dec 5 at 8:00 AM") are for
 * surfaces without a family-specific date format.
 *
 * A label is `null` when no time is known (a cached row from before the columns), so such a
 * show prints exactly the date it always did.
 */
export interface EntryWindowDisplay {
  timeZone: string;
  /** `HH:MM:SS` as stored, for the countdown; `null` reads as the 23:59 default. */
  openTime: string | null;
  closeTime: string | null;
  /** "8:00 AM" */
  openTimeLabel: string | null;
  closeTimeLabel: string | null;
  /** "Dec 5 at 8:00 AM" */
  opensLabel: string | null;
  closesLabel: string | null;
}

export function buildEntryWindowDisplay(
  show:
    | Pick<
        Show,
        | 'entryOpenDate'
        | 'entryCloseDate'
        | 'entryOpenTime'
        | 'entryCloseTime'
        | 'entryWindowTimeZone'
      >
    | null
    | undefined,
  trials: readonly EntryWindowTrial[] | undefined,
  fallbackCloseDate?: string | null
): EntryWindowDisplay {
  const openTime = show?.entryOpenTime ?? null;
  const closeTime = show?.entryCloseTime ?? null;
  const closeDate = fallbackCloseDate ?? (show?.entryCloseDate || null);
  return {
    timeZone: show?.entryWindowTimeZone ?? getEntryWindowTimezone(trials),
    openTime,
    closeTime,
    openTimeLabel: formatEntryTime(openTime),
    closeTimeLabel: formatEntryTime(closeTime),
    opensLabel: formatEntryWindowLabel(show?.entryOpenDate, openTime),
    closesLabel: formatEntryWindowLabel(closeDate, closeTime),
  };
}
