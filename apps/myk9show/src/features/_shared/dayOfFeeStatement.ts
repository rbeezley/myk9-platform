/**
 * ONE answer to "what does this show say about day-of-show entries?" (MYK9-2644), read by the
 * premium (every style) and the public show page, so they cannot drift.
 *
 *   - the show takes day-of entries and has a day-of fee above 0: print that fee;
 *   - the show takes day-of entries and has no day-of fee (blank or 0): print nothing. A 0 means
 *     "no separate tier, follow the pre-entry fee" (migration 20260829030000), never "free", so
 *     "Day-of: $0" must not appear;
 *   - the show takes no day-of entries (`shows.accepts_day_of_entries = false`): print
 *     "Pre-entry only. No day-of-show entries." in place of a day-of fee, whatever fee is stored.
 *
 * An absent switch reads as on, the column default.
 */

import { utcCalendarDate } from './isDayOfShowEntry';

export const PRE_ENTRY_ONLY_HEADLINE = 'Pre-entry only';
export const NO_DAY_OF_ENTRIES = 'No day-of-show entries.';
export const PRE_ENTRY_ONLY_STATEMENT = `${PRE_ENTRY_ONLY_HEADLINE}. ${NO_DAY_OF_ENTRIES}`;

export type DayOfFeeStatement =
  { kind: 'fee'; amount: number } | { kind: 'pre-entry-only'; text: string } | { kind: 'none' };

export function dayOfFeeStatement(show: {
  acceptsDayOfEntries?: boolean | null | undefined;
  dayOfShowFee?: number | string | null | undefined;
}): DayOfFeeStatement {
  if (show.acceptsDayOfEntries === false) {
    return { kind: 'pre-entry-only', text: PRE_ENTRY_ONLY_STATEMENT };
  }
  const raw = show.dayOfShowFee;
  const amount = typeof raw === 'string' ? parseFloat(raw.replace(/[$,]/g, '')) : raw;
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0
    ? { kind: 'fee', amount }
    : { kind: 'none' };
}

/**
 * A show that takes no day-of entries must close entries before its first show day, or an
 * exhibitor could still enter on show day at the pre-entry fee (the entry-close guard allows
 * the close date itself). Both dates are read as calendar days, as `isDayOfShowEntry` does.
 */
export function noDayOfCloseDateError(show: {
  acceptsDayOfEntries?: boolean | null | undefined;
  startDate?: string | null | undefined;
  entryCloseDate?: string | null | undefined;
}): string | null {
  if (show.acceptsDayOfEntries !== false) return null;
  const close = utcCalendarDate(show.entryCloseDate);
  const start = utcCalendarDate(show.startDate);
  if (!close || !start || close < start) return null;
  return 'A show with no day-of entries must close entries before its first show day.';
}
